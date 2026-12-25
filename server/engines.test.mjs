import "../shared/test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createEngines, hostsFrom, normalize, probeArgs } from "./engines.mjs";

test("normalize keeps Cursor to Composer and Grok, fills Claude, wraps single models", () => {
  const n = normalize({
    claude: { version: "2.1.316 (Claude Code)" },
    codex: { version: "codex-cli 0.166.0", models: { id: "gpt-6.1-sol", label: "GPT-6.1-Sol", blurb: "Workhorse" } },
    cursor: { version: "x", models: [{ id: "composer-2.5", label: "Composer 2.5" }, { id: "claude-opus-5-thinking-high", label: "Claude" }, { id: "gpt-5.2", label: "GPT" }, { id: "cursor-grok-4.5-high", label: "Grok 4.5" }] },
  });
  assert.equal(n.claude.models.length, 4);
  assert.deepEqual(n.codex.models, [{ id: "gpt-6.1-sol", label: "GPT-6.1-Sol", blurb: "Workhorse" }]);
  assert.deepEqual(n.cursor.models.map((m) => m.id), ["composer-2.5", "cursor-grok-4.5-high"]);
});

test("probe runs locally on this PC and over ssh for the other", () => {
  assert.equal(probeArgs({ name: "MAIN-PC", ssh: "joshb@main-pc" }, "MAIN-PC")[0], "powershell");
  const ssh = probeArgs({ name: "STREAM-PC", ssh: "josh@stream-pc" }, "MAIN-PC");
  assert.equal(ssh[0], "ssh");
  assert.deepEqual(ssh.slice(ssh.indexOf("--"), ssh.indexOf("--") + 3), ["--", "josh@stream-pc", "powershell"]);
  assert.equal(probeArgs({ name: "BOX", local: true }, "OTHER")[0], "powershell");
});

test("hosts come from config: the local machine and machines with ssh", async () => {
  const config = { machines: [{ name: "A", local: true }, { name: "B", local: false, ssh: "me@b" }, { name: "C", local: false, ip: "192.168.1.9" }] };
  assert.deepEqual(hostsFrom(config).map((h) => h.name), ["A", "B"]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "engines-"));
  const seen = [];
  const e = createEngines({ file: path.join(dir, "engines.json"), hosts: () => hostsFrom(config), probe: async (h) => { seen.push(h.name); return JSON.stringify({ claude: { version: "2", path: "C:/bin/claude.exe" } }); } });
  const d = await e.refresh();
  assert.deepEqual(seen, ["A", "B"]);
  assert.equal(d.hosts.A.engines.claude.path, "C:/bin/claude.exe");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a failed PC keeps its last known engines and reports the error", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "engines-"));
  const file = path.join(dir, "engines.json");
  let fail = false;
  const e = createEngines({ file, hosts: [{ name: "A" }], probe: async () => { if (fail) throw new Error("ssh down"); return JSON.stringify({ grok: { version: "1", models: [{ id: "grok-4.7", label: "grok-4.7" }] } }); } });
  await e.refresh();
  fail = true;
  const d = await e.refresh();
  assert.equal(d.hosts.A.ok, false);
  assert.equal(d.hosts.A.error, "ssh down");
  assert.equal(d.hosts.A.engines.grok.models[0].id, "grok-4.7");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("CANOPY_STANDALONE=1 limits hosts to the local machine", () => {
  const config = { machines: [{ name: "A", local: true }, { name: "B", ssh: "b" }] };
  const previous = process.env.CANOPY_STANDALONE;
  process.env.CANOPY_STANDALONE = "1";
  try { assert.deepEqual(hostsFrom(config).map((h) => h.name), ["A"]); } finally {
    if (previous === undefined) delete process.env.CANOPY_STANDALONE;
    else process.env.CANOPY_STANDALONE = previous;
  }
});

test("antigravity keeps Gemini models and drops orchestrator and Claude ids; signed out stays installed", () => {
  const n = normalize({ antigravity: { version: "1.6.4", models: [{ id: "gemini-4-neon-low", label: "G" }, { id: "gemini-pro-orchestrator-x", label: "O" }, { id: "claude-x", label: "C" }] }, grok: { version: "1" } });
  assert.deepEqual(n.antigravity.models.map((m) => m.id), ["gemini-4-neon-low"]);
  assert.deepEqual(normalize({ antigravity: { version: "1.6.4", models: [] } }).antigravity.models, []);
});

test("the Windows probe looks in PATH exes, Packages and Links for agy", () => {
  const script = Buffer.from(probeArgs({ name: "A", local: true }, "A").at(-1), "base64").toString("utf16le");
  assert.match(script, /Where-Object \{ \$_\.Source -like '\*\.exe' \}/);
  assert.match(script, /Google\.AntigravityCLI_\*\\agy\.exe/);
  assert.match(script, /WinGet\\Links\\agy\.exe/);
});

test("POSIX probe finds CLIs and parses models with an injected runner", async () => {
  const { probePosix } = await import("./engines.mjs");
  const { makePlatform } = await import("./platform.mjs");
  const plat = makePlatform({ platform: "linux", env: {}, home: "/home/u", hostname: "box", exists: () => false });
  const out = {
    "claude --version": "2.1.0 (Claude Code)\n",
    "codex --version": "codex-cli 0.1\n",
    "codex debug models": JSON.stringify({ models: [{ slug: "m1", display_name: "M One", description: "d", visibility: "list" }, { slug: "m2", visibility: "hide" }] }),
    "cursor-agent --version": "1.0\n",
    "cursor-agent models": "composer-2.5 - Composer 2.5 (default)\nnot a model line\n",
    "grok --version": "grok 1\n",
    "grok models": "* grok-4.7-high\n- grok-4.7-xhigh\n",
    "agy --version": "1.6.4\n",
    "agy models": "Fetching available models...\ngemini-4-neon-low\tGemini 4 Neon (Low)\nclaude-x\tClaude X\n",
  };
  const found = new Set(["claude", "codex", "cursor-agent", "grok", "agy"]);
  const exec = async (cmd, args) => {
    if (cmd === "/bin/sh") { const name = args[1].replace("command -v ", ""); return found.has(name) ? `/usr/bin/${name}\n` : null; }
    return out[`${cmd.split("/").pop()} ${args.join(" ")}`] ?? null;
  };
  const r = JSON.parse(await probePosix({ exec, plat }));
  assert.equal(r.claude.version, "2.1.0 (Claude Code)");
  assert.deepEqual(r.codex.models, [{ id: "m1", label: "M One", blurb: "d" }]);
  assert.deepEqual(r.cursor.models, [{ id: "composer-2.5", label: "Composer 2.5" }]);
  assert.deepEqual(r.grok.models.map((m) => m.id), ["grok-4.7-high", "grok-4.7-xhigh"]);
  assert.equal(r.antigravity.version, "1.6.4");
  assert.deepEqual(r.antigravity.models.map((m) => m.id), ["gemini-4-neon-low", "claude-x"]);
  found.delete("agy");
  assert.equal(JSON.parse(await probePosix({ exec, plat })).antigravity, undefined);
  found.delete("grok");
  assert.equal(JSON.parse(await probePosix({ exec, plat })).grok, undefined);
});

test("POSIX probe runs the newest of two installs and finds an nvm-only install without a login PATH", async () => {
  const { probePosix } = await import("./engines.mjs");
  const { makePlatform } = await import("./platform.mjs");
  const plat = makePlatform({ platform: "linux", env: {}, home: "/h", hostname: "box", exists: () => false });
  const ver = { "/old/bin/claude": "2.1.75 (Claude Code)\n", "/n/bin/claude": "2.1.323 (Claude Code)\n" };
  const exec = async (cmd, args) => cmd === "/bin/sh" ? (args[1].startsWith("which -a") ? "/old/bin/claude\n/n/bin/claude\n" : "/old/bin/claude\n") : ver[cmd] ?? null;
  assert.equal(JSON.parse(await probePosix({ exec, plat })).claude.path, "/n/bin/claude");
  plat.cliDirs = () => ["/nvm/versions/node/v22.1.0/bin/claude"];
  const only = async (cmd) => cmd === "/nvm/versions/node/v22.1.0/bin/claude" ? "2.1.323 (Claude Code)\n" : null;
  const r = JSON.parse(await probePosix({ exec: only, plat, exists: () => true }));
  assert.equal(r.claude.path, "/nvm/versions/node/v22.1.0/bin/claude");
});

test("engines cache saves whole with no tmp file left behind", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "engines-atomic-"));
  const file = path.join(dir, "engines.json");
  const e = createEngines({ file, hosts: [{ name: "A" }], probe: async () => JSON.stringify({ grok: { version: "1", models: [{ id: "grok-4.7", label: "grok-4.7" }] } }) });
  await e.refresh();
  assert.deepEqual(fs.readdirSync(dir), ["engines.json"]);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).hosts.A.ok, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a remote Mac is probed with POSIX commands over ssh, a remote Windows PC with PowerShell", async () => {
  const { probeHost } = await import("./engines.mjs");
  const calls = [];
  const exec = async (cmd, args) => {
    calls.push([cmd, ...args]);
    const remote = args.at(-1);
    if (remote === "uname -s") return "Darwin\n";
    if (remote.includes("command -v claude")) return "/opt/homebrew/bin/claude\n";
    if (remote === "'/opt/homebrew/bin/claude' '--version'") return "2.1.400 (Claude Code)\n";
    return null;
  };
  const out = JSON.parse(await probeHost({ name: "MAC", ssh: "josh@mac" }, { exec, local: "MAIN-PC", runProbe: () => { throw new Error("no PowerShell on a Mac"); } }));
  assert.equal(out.claude.path, "/opt/homebrew/bin/claude");
  assert.equal(out.claude.version, "2.1.400 (Claude Code)");
  assert.ok(calls.every((c) => c[0] === "ssh" && c.includes("josh@mac")));
  let ps = null;
  const win = await probeHost({ name: "STREAM-PC", ssh: "josh@stream-pc" }, { exec: async () => null, local: "MAIN-PC", runProbe: async (a) => { ps = a; return "{}"; } });
  assert.equal(win, "{}");
  assert.ok(ps.includes("powershell"));
});

test("the Windows probe resolves CLIs as applications, so an npm install gives its .cmd, not its .ps1", () => {
  const ps = probeArgs({ name: "A", local: true }, "A");
  const script = Buffer.from(ps.at(-1), "base64").toString("utf16le");
  for (const cli of ["claude", "codex", "grok", "agy"]) assert.match(script, new RegExp(`Get-Command ${cli} -CommandType Application`));
});

test("a refresh asked for during a probe runs its own probe after it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "engines-"));
  let version = "1";
  let probes = 0;
  const e = createEngines({ file: path.join(dir, "engines.json"), hosts: [{ name: "A" }], probe: async () => { probes++; const v = version; await new Promise((r) => setTimeout(r, 30)); return JSON.stringify({ claude: { version: v } }); } });
  try {
    const first = e.refresh();
    version = "2";
    const second = await e.refresh();
    await first;
    assert.equal(second.hosts.A.engines.claude.version, "2");
    assert.equal(probes, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("refresh survives an engines file without hosts", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "engines-"));
  try {
    for (const text of ["{}", "null"]) {
      const file = path.join(dir, "engines.json");
      fs.writeFileSync(file, text);
      const e = createEngines({ file, hosts: [{ name: "A" }], probe: async () => { throw new Error("down"); } });
      const d = await e.refresh();
      assert.equal(d.hosts.A.ok, false);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("claudeInstalls lists every claude on the PATH once with its version", async () => {
  const { claudeInstalls } = await import("./engines.mjs");
  const { makePlatform } = await import("./platform.mjs");
  const exec = async (c, a) => c === "/bin/sh" ? "/opt/homebrew/bin/claude\n/n/bin/claude\n/n/bin/claude\n" : `${c === "/n/bin/claude" ? "2.1.323" : "2.1.75"} (Claude Code)\n`;
  const plat = makePlatform({ platform: "darwin", env: {}, home: "/h", exists: () => false });
  assert.deepEqual(await claudeInstalls({ exec, plat, exists: () => false }),
    [{ path: "/opt/homebrew/bin/claude", version: "2.1.75 (Claude Code)" }, { path: "/n/bin/claude", version: "2.1.323 (Claude Code)" }]);
  // A login sh that skips ~/.local/bin still finds the native install there.
  const local = await claudeInstalls({ exec, plat, exists: (f) => f === "/h/.local/bin/claude" });
  assert.deepEqual(local.map((c) => c.path), ["/opt/homebrew/bin/claude", "/n/bin/claude", "/h/.local/bin/claude"]);
});
