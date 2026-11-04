import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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
  const run = async (args, opts) => {
    calls.push({ args, opts });
    if (args[0] === "--bg") { agents.push({ id: "abc123", sessionId: "s-1", state: "working" }); return "backgrounded · abc123\n  claude agents  list sessions\n"; }
    if (args[0] === "agents") return JSON.stringify(agents);
    if (args[0] === "logs") return "/remote-control is active · Continue at https://claude.ai/code/session_01Xyz\n";
    return "";
  };
  return { d, login, home, project, file, calls, agents, ra: createRemoteAgents({ file, run, home }) };
}

test("refuses to start on a login that is not the Maven AGI account", async () => {
  const t = setup({ email: "joshua.hillard4@gmail.com" });
  try {
    assert.equal(t.ra.list().account.ok, false);
    await assert.rejects(t.ra.start("desk", { prompt: "hi" }), (err) => err.status === 409 && /only on jhillard@mavenagi.com/.test(err.message) && /joshua.hillard4@gmail.com/.test(err.message));
    assert.equal(t.calls.length, 0);
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("a set self-hosted environment refuses instead of starting", async () => {
  const t = setup({ environment: "ccpool_123" });
  try {
    await assert.rejects(t.ra.start("desk", {}), (err) => err.status === 501);
    assert.equal(t.calls.length, 0);
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});

test("starts a background Remote Control session on the login with the soul, rules, MCP servers and write guard", async () => {
  const t = setup();
  try {
    process.env.ANTHROPIC_API_KEY = "sk-test";
    const r = await t.ra.start("desk", { prompt: "Run the habit" });
    delete process.env.ANTHROPIC_API_KEY;
    assert.equal(r.id, "abc123");
    assert.equal(r.account, MAVEN);
    const { args, opts } = t.calls[0];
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

test("lastText reads the newest assistant text from a transcript", () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lt-")), "t.jsonl");
  fs.writeFileSync(f, [
    { type: "assistant", message: { content: [{ type: "text", text: "first" }] } },
    { type: "user", message: { content: "x" } },
    { type: "assistant", message: { content: [{ type: "tool_use" }] } },
    { type: "assistant", message: { content: [{ type: "text", text: "last" }] } },
  ].map((r) => JSON.stringify(r)).join("\n"));
  assert.equal(lastText(f), "last");
  assert.equal(lastText(f + ".missing"), "");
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
    assert.match(t.calls[0].args.at(-1), new RegExp(`^Check asks\\n\\nIf there is nothing worth reporting, reply with exactly ${SENTINEL}\\.$`));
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
