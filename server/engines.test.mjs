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
  process.env.CANOPY_STANDALONE = "1";
  try { assert.deepEqual(hostsFrom(config).map((h) => h.name), ["A"]); } finally { delete process.env.CANOPY_STANDALONE; }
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
  };
  const found = new Set(["claude", "codex", "cursor-agent", "grok"]);
  const exec = async (cmd, args) => {
    if (cmd === "/bin/sh") { const name = args[1].replace("command -v ", ""); return found.has(name) ? `/usr/bin/${name}\n` : null; }
    return out[`${cmd.split("/").pop()} ${args.join(" ")}`] ?? null;
  };
  const r = JSON.parse(await probePosix({ exec, plat }));
  assert.equal(r.claude.version, "2.1.0 (Claude Code)");
  assert.deepEqual(r.codex.models, [{ id: "m1", label: "M One", blurb: "d" }]);
  assert.deepEqual(r.cursor.models, [{ id: "composer-2.5", label: "Composer 2.5" }]);
  assert.deepEqual(r.grok.models.map((m) => m.id), ["grok-4.7-high", "grok-4.7-xhigh"]);
  found.delete("grok");
  assert.equal(JSON.parse(await probePosix({ exec, plat })).grok, undefined);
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
