import test, { mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { platform } from "./platform.mjs";
import { createRemoteAgents, lastText } from "./remoteAgents.mjs";
import { createAutomations, SENTINEL } from "./automations.mjs";

const MAVEN = "jhillard@mavenagi.com";

function setup({ email = MAVEN, environment = null } = {}) {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "remote-agents-")));
  const login = path.join(d, "login");
  const home = path.join(d, "home");
  const project = path.join(d, "project");
  for (const f of [login, path.join(home, ".claude"), project]) fs.mkdirSync(f, { recursive: true });
  fs.writeFileSync(path.join(login, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: email }, userID: "u" }));
  fs.writeFileSync(path.join(home, ".claude", "settings.json"), JSON.stringify({ apiKeyHelper: "k", env: { ANTHROPIC_API_KEY: "x", KEEP: "1" }, hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "rtk" }] }] } }));
  fs.writeFileSync(path.join(home, ".claude.json"), JSON.stringify({ mcpServers: { "maven-intelligence": { command: "mi" }, secret: { command: "s", env: { TOKEN: "t" } } } }));
  fs.writeFileSync(path.join(d, "SOUL.md"), "# Desk soul");
  fs.writeFileSync(path.join(d, "rules.md"), "Shared rules");
  const file = path.join(d, "cloud-agents.json");
  fs.writeFileSync(file, JSON.stringify({
    configDir: login, expectEmail: MAVEN, environment, rules: [path.join(d, "rules.md")],
    agents: [{ id: "desk", name: "Desk", soul: path.join(d, "SOUL.md"), cwd: project, model: "claude-opus-5-5", effort: "high" }],
  }));
  const calls = [];
  const agents = [];
  const state = { loggedIn: true };
  const run = async (args, opts) => {
    calls.push({ args, opts });
    if (args[0] === "auth") return JSON.stringify({ loggedIn: state.loggedIn });
    if (args[0] === "--bg") { agents.push({ id: "abc123", sessionId: "s-1", state: "working" }); return "backgrounded · abc123\n  claude agents  list sessions\n"; }
    if (args[0] === "agents") return JSON.stringify(agents);
    if (args[0] === "logs") return "/remote-control is active · Continue at https://claude.ai/code/session_01Xyz\n";
    return "";
  };
  const bg = () => calls.filter((c) => c.args[0] === "--bg");
  return { d, login, home, project, file, calls, agents, state, bg, ra: createRemoteAgents({ file, run, home, now: () => state.now ?? Date.now() }) };
}

test("refuses to start on a login that is not the Maven AGI account", async () => {
  const t = setup({ email: "joshua.hillard4@gmail.com" });
  try {
    assert.equal(t.ra.list().account.ok, false);
    await assert.rejects(t.ra.start("desk", { prompt: "hi" }), (err) => err.status === 409 && /only on jhillard@mavenagi.com/.test(err.message) && /joshua.hillard4@gmail.com/.test(err.message));
    assert.equal(t.bg().length, 0);
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("a set self-hosted environment refuses instead of starting", async () => {
  const t = setup({ environment: "ccpool_123" });
  try {
    await assert.rejects(t.ra.start("desk", {}), (err) => err.status === 501);
    assert.equal(t.bg().length, 0);
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("writePrivate retries rename on EBUSY and still writes the login file", async () => {
  const t = setup();
  const f = path.join(t.login, ".claude.json");
  const real = fs.renameSync;
  let calls = 0;
  const rename = mock.method(fs, "renameSync", (a, b) => {
    if (calls++ === 0 && String(a).endsWith(".tmp")) throw Object.assign(new Error("busy"), { code: "EBUSY" });
    return real(a, b);
  });
  try {
    await t.ra.start("desk", { prompt: "hi" });
    assert.equal(JSON.parse(fs.readFileSync(f, "utf8")).projects[t.project].hasTrustDialogAccepted, true);
    if (process.platform !== "win32") assert.equal(fs.statSync(f).mode & 0o777, 0o600);
    assert.equal(fs.readdirSync(t.login).some((n) => n.endsWith(".tmp")), false);
  } finally { rename.mock.restore(); fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("writePrivate keeps the private file and removes its temp after repeated EBUSY", async () => {
  const t = setup();
  const f = path.join(t.login, ".claude.json");
  const before = fs.readFileSync(f, "utf8");
  let calls = 0;
  const rename = mock.method(fs, "renameSync", () => {
    calls++;
    throw Object.assign(new Error("busy"), { code: "EBUSY" });
  });
  try {
    await assert.rejects(t.ra.start("desk", { prompt: "hi" }), { code: "EBUSY" });
    assert.equal(calls, 5);
    assert.equal(fs.readFileSync(f, "utf8"), before);
    assert.equal(fs.readdirSync(t.login).some((n) => n.endsWith(".tmp")), false);
    assert.equal(t.bg().length, 0);
  } finally { rename.mock.restore(); fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("starts a background Remote Control session on the login with the soul, rules, MCP servers and write guard", async () => {
  const t = setup();
  try {
    process.env.ANTHROPIC_API_KEY = "sk-test";
    const r = await t.ra.start("desk", { prompt: "Run the habit" });
    delete process.env.ANTHROPIC_API_KEY;
    assert.equal(r.id, "abc123");
    assert.equal(r.account, MAVEN);
    const { args, opts } = t.bg()[0];
    assert.equal(opts.env.CLAUDE_CONFIG_DIR, t.login);
    assert.equal(opts.env.ANTHROPIC_API_KEY, undefined);
    assert.equal(opts.cwd, t.project);
    assert.deepEqual(args.slice(0, 9), ["--bg", "--remote-control", "Desk", "--model", "claude-opus-5-5", "--effort", "high", "--permission-mode", "auto"]);
    assert.equal(args.at(-1), "Run the habit");
    assert.equal(args.at(-2), "--", "a list flag right before the prompt would swallow it");
    const at = (flag) => args[args.indexOf(flag) + 1];
    assert.equal(at("--add-dir"), t.home);
    assert.equal(fs.readFileSync(at("--append-system-prompt-file"), "utf8"), "# Desk soul\n\n---\n\nShared rules\n");
    const settings = JSON.parse(fs.readFileSync(at("--settings"), "utf8"));
    assert.equal(settings.hooks.PreToolUse.length, 2);
    assert.equal(settings.apiKeyHelper, undefined);
    assert.deepEqual(settings.env, { KEEP: "1" });
    assert.match(settings.hooks.PreToolUse[1].hooks[0].command, /cloud_write_guard\.py/);
    assert.deepEqual(JSON.parse(fs.readFileSync(at("--mcp-config"), "utf8")), { mcpServers: { "maven-intelligence": { command: "mi" } } });
    const login = JSON.parse(fs.readFileSync(path.join(t.login, ".claude.json"), "utf8"));
    assert.equal(login.oauthAccount.emailAddress, MAVEN);
    assert.equal(login.projects[t.project].hasTrustDialogAccepted, true);
    if (process.platform !== "win32") assert.equal(fs.statSync(path.join(t.login, ".claude.json")).mode & 0o777, 0o600); // Windows has no POSIX mode bits
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("the add-dir home folder is trusted along with the working folder", async () => {
  const t = setup();
  try {
    await t.ra.start("desk", { prompt: "hi" });
    const projects = JSON.parse(fs.readFileSync(path.join(t.login, ".claude.json"), "utf8")).projects;
    assert.equal(projects[t.project].hasTrustDialogAccepted, true);
    assert.equal(projects[t.home].hasTrustDialogAccepted, true);
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("a signed-out automation login refuses with a sign-in message and starts nothing", async () => {
  const t = setup();
  t.state.loggedIn = false;
  try {
    await assert.rejects(t.ra.start("desk", { prompt: "hi" }), (err) => err.status === 409 && err.message === "Automation login is signed out. Sign in on the Maven AGI account under Settings > Connections.");
    assert.equal(t.bg().length, 0);
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("the default runner reads loggedIn false from the stdout of an exit-1 auth status", async () => {
  const t = setup();
  const shim = path.join(t.d, platform.win ? "claude.cmd" : "claude");
  fs.writeFileSync(shim, platform.win ? "@echo {\"loggedIn\": false}\r\n@exit /b 1\r\n" : "#!/bin/sh\necho '{\"loggedIn\": false}'\nexit 1\n", { mode: 0o755 });
  const before = process.env.CANOPY_CLAUDE;
  process.env.CANOPY_CLAUDE = shim;
  try {
    const ra = createRemoteAgents({ file: t.file, home: t.home });
    await assert.rejects(ra.start("desk", { prompt: "go" }), (err) => err.status === 409 && /signed out/.test(err.message));
  } finally {
    if (before === undefined) delete process.env.CANOPY_CLAUDE; else process.env.CANOPY_CLAUDE = before;
    fs.rmSync(t.d, { recursive: true, force: true });
  }
});

test("auth status is cached for 60 seconds and rechecked after", async () => {
  const t = setup();
  const auths = () => t.calls.filter((c) => c.args[0] === "auth").length;
  t.state.now = 1_000_000;
  try {
    await t.ra.start("desk", { prompt: "a" });
    await t.ra.start("desk", { prompt: "b" });
    assert.equal(auths(), 1);
    t.state.now += 59_000;
    await t.ra.start("desk", { prompt: "c" });
    assert.equal(auths(), 1);
    t.state.now += 2_000;
    t.state.loggedIn = false;
    await assert.rejects(t.ra.start("desk", { prompt: "d" }), { status: 409 });
    assert.equal(auths(), 2);
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("list reports account.signedIn as null before a check, then true or false", async () => {
  const t = setup();
  try {
    assert.equal(t.ra.list().account.signedIn, null);
    await t.ra.start("desk", { prompt: "a" });
    assert.equal(t.ra.list().account.signedIn, true);
    t.state.now = Date.now() + 120_000;
    t.state.loggedIn = false;
    await assert.rejects(t.ra.start("desk", { prompt: "b" }), { status: 409 });
    assert.equal(t.ra.list().account.signedIn, false);
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("lastText reads the newest assistant text from a transcript tail without blocking", async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lt-")), "t.jsonl");
  fs.writeFileSync(f, [
    { type: "assistant", message: { content: [{ type: "text", text: "first" }] } },
    { type: "user", message: { content: "x" } },
    { type: "assistant", message: { content: [{ type: "tool_use" }] } },
    { type: "assistant", message: { content: [{ type: "text", text: "last" }] } },
  ].map((r) => JSON.stringify(r)).join("\n"));
  const p = lastText(f);
  assert.ok(p instanceof Promise);
  assert.equal(await p, "last");
  assert.equal(await lastText(f + ".missing"), "");
  fs.appendFileSync(f, "\n" + JSON.stringify({ type: "user", message: { content: "x".repeat(3 << 20) } }) + "\n" + JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "newest" }] } }));
  assert.equal(await lastText(f), "newest", "a partial first line in the tail is skipped");
  fs.rmSync(path.dirname(f), { recursive: true, force: true });
});

test("a habit with an agent runs as a cloud session, ends quiet on the sentinel and stops that session", async () => {
  const t = setup();
  const timers = [];
  try {
    const autos = createAutomations({
      file: path.join(t.d, "automations.json"), sessions: { stop() {}, subscribe() { return () => {}; } }, remote: t.ra,
      setTimer: (fn) => (timers.push(fn), timers.length), clearTimer: () => {},
    });
    const a = autos.create({ name: "Inbound asks", prompt: "Check asks", cwd: t.project, agent: "desk", triggers: [{ kind: "time", scheduleKind: "weekdays", time: "12:00" }] });
    assert.equal(a.agent, "desk");
    const run = await autos.runNow(a.id);
    assert.equal(run.status, "running");
    assert.equal(run.cloudId, "abc123");
    assert.equal(run.account, MAVEN);
    assert.match(t.bg()[0].args.at(-1), new RegExp(`^Check asks\\n\\nIf there is nothing worth reporting, reply with exactly ${SENTINEL}\\.$`));
    const dir = path.join(t.login, "projects", t.project.replace(/[^A-Za-z0-9]/g, "-"));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "s-1.jsonl"), JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: SENTINEL }] } }));
    t.agents[0].state = "done";
    await timers.at(-1)();
    const done = autos.runs(a.id)[0];
    assert.equal(done.status, "done");
    assert.equal(done.posted, false);
    assert.equal(done.url, "https://claude.ai/code/session_01Xyz");
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(t.calls.at(-1).args, ["stop", "abc123"]);
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("a habit whose cloud agent refuses to start records a failed run with the reason", async () => {
  const t = setup({ email: "someone@else.com" });
  try {
    const autos = createAutomations({ file: path.join(t.d, "automations.json"), sessions: {}, remote: t.ra, setTimer: () => 0, clearTimer: () => {} });
    const a = autos.create({ name: "Morning agenda", prompt: "Agenda", cwd: t.project, agent: "desk", triggers: [{ kind: "time", scheduleKind: "weekdays", time: "05:00" }] });
    const run = await autos.runNow(a.id);
    assert.equal(run.status, "failed");
    assert.match(run.error, /only on jhillard@mavenagi.com/);
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("after a restart a cloud run nobody watches is failed and its session stopped", async () => {
  const t = setup();
  try {
    const file = path.join(t.d, "automations.json");
    const opts = { file, sessions: { stop() {}, subscribe() { return () => {}; } }, setTimer: () => 0, clearTimer: () => {} };
    const autos = createAutomations({ ...opts, remote: t.ra });
    const a = autos.create({ name: "Meeting capture", prompt: "Capture", cwd: t.project, agent: "desk", triggers: [{ kind: "time", scheduleKind: "hourly", minute: 40 }] });
    await autos.runNow(a.id);
    const stopped = [];
    const again = createAutomations({ ...opts, remote: { stop: async (id) => { stopped.push(id); } } });
    await again.start();
    again.stop();
    assert.deepEqual(stopped, ["abc123"]);
    assert.equal(again.runs(a.id)[0].error, "server restarted");
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("the write guard hook runs this OS's python and denies when the interpreter cannot start", async () => {
  const t = setup();
  try {
    await t.ra.start("desk", { prompt: "go" });
    const { args } = t.bg()[0];
    const settings = JSON.parse(fs.readFileSync(args[args.indexOf("--settings") + 1], "utf8"));
    const command = settings.hooks.PreToolUse[1].hooks[0].command;
    assert.ok(command.startsWith(`${platform.python} `), command);
    const missing = spawnSync(command.replace(platform.python, "canopy-no-such-python"), { shell: true, stdio: "ignore" });
    assert.equal(missing.status, 2);
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("the account error reads as a sentence when no login folder is set", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "remote-agents-"));
  try {
    const ra = createRemoteAgents({ file: path.join(d, "cloud-agents.json"), run: async () => "" });
    assert.equal(ra.account().error, "Cloud agents start only on the configured account. No login folder is set.");
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test("the default runner starts claude through a Windows .cmd shim", async () => {
  const t = setup();
  const shim = path.join(t.d, platform.win ? "claude.cmd" : "claude");
  fs.writeFileSync(shim, platform.win ? "@echo backgrounded abc123\r\n" : "#!/bin/sh\necho backgrounded abc123\n", { mode: 0o755 });
  const before = process.env.CANOPY_CLAUDE;
  process.env.CANOPY_CLAUDE = shim;
  try {
    const ra = createRemoteAgents({ file: t.file, home: t.home });
    assert.equal((await ra.start("desk", { prompt: "go" })).id, "abc123");
  } finally {
    if (before === undefined) delete process.env.CANOPY_CLAUDE; else process.env.CANOPY_CLAUDE = before;
    fs.rmSync(t.d, { recursive: true, force: true });
  }
});

test("the default runner passes a prompt with newlines and quotes intact through an npm shim", async () => {
  const t = setup();
  const pkg = path.join(t.d, "bin", "node_modules", "fake-claude");
  fs.mkdirSync(pkg, { recursive: true });
  const cli = path.join(pkg, "cli.js");
  const seen = path.join(t.d, "argv.json");
  fs.writeFileSync(cli, `#!/usr/bin/env node\nrequire("fs").writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv.slice(2)));\nconsole.log("backgrounded abc123");\n`, { mode: 0o755 });
  const shim = path.join(t.d, "bin", "claude.cmd");
  fs.writeFileSync(shim, `@ECHO off\r\nIF EXIST "%dp0%\\node.exe" (SET "_prog=%dp0%\\node.exe") ELSE (SET "_prog=node")\r\n"%_prog%" "%dp0%\\node_modules\\fake-claude\\cli.js" %*\r\n`);
  const before = process.env.CANOPY_CLAUDE;
  process.env.CANOPY_CLAUDE = platform.win ? shim : cli;
  const prompt = 'Check the board.\nThen say "done" & stop.';
  try {
    const ra = createRemoteAgents({ file: t.file, home: t.home });
    assert.equal((await ra.start("desk", { prompt })).id, "abc123");
    assert.equal(JSON.parse(fs.readFileSync(seen, "utf8")).at(-1), prompt);
  } finally {
    if (before === undefined) delete process.env.CANOPY_CLAUDE; else process.env.CANOPY_CLAUDE = before;
    fs.rmSync(t.d, { recursive: true, force: true });
  }
});

test("a remote-control session whose turn ended reports working with status idle, and poll reads its answer", async () => {
  const t = setup();
  try {
    const r = await t.ra.start("desk", { prompt: "1-1 owed check" });
    const dir = path.join(t.login, "projects", t.project.replace(/[^A-Za-z0-9]/g, "-"));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "s-1.jsonl"), JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "You owe 0." }] } }));
    assert.equal((await t.ra.poll(r.id)).state, "running");
    t.agents[0].status = "idle";
    assert.deepEqual(await t.ra.poll(r.id), { state: "done", url: "https://claude.ai/code/session_01Xyz", sessionId: "s-1", text: "You owe 0." });
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

for (const [cli, canopy] of [["stopped", "ended"], ["failed", "ended"], ["blocked", "blocked"]]) {
  test(`a ${cli} remote-control session polls as ${canopy}, not running`, async () => {
    const t = setup();
    try {
      const r = await t.ra.start("desk", { prompt: "hi" });
      t.agents[0].state = cli;
      assert.equal((await t.ra.poll(r.id)).state, canopy);
    } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
  });
}
