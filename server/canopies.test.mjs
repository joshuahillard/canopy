import test, { mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createCanopies } from "./canopies.mjs";
import { createRemoteAgents } from "./remoteAgents.mjs";

const MAVEN = "jhillard@mavenagi.com";

function setup({ expectEmail = MAVEN } = {}) {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "canopies-")));
  test.after(() => fs.rmSync(d, { recursive: true, force: true }));
  const login = path.join(d, "login"), home = path.join(d, "home"), project = path.join(d, "project"), sessions = path.join(d, "sessions");
  for (const f of [login, path.join(home, ".claude"), project, sessions]) fs.mkdirSync(f, { recursive: true });
  fs.writeFileSync(path.join(login, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: MAVEN } }));
  fs.writeFileSync(path.join(home, ".claude", "settings.json"), "{}");
  fs.writeFileSync(path.join(home, ".claude.json"), "{}");
  fs.writeFileSync(path.join(d, "rules.md"), "rules");
  for (const id of ["desk", "build"]) fs.writeFileSync(path.join(d, `${id}.SOUL.md`), `# ${id} soul`);
  const file = path.join(d, "cloud-agents.json");
  const agent = (id, name) => ({ id, name, soul: path.join(d, `${id}.SOUL.md`), cwd: project, model: "claude-opus-5-5", effort: "high" });
  fs.writeFileSync(file, JSON.stringify({ configDir: login, expectEmail, rules: [path.join(d, "rules.md")], agents: [agent("desk", "Desk"), agent("build", "Build")] }));
  fs.writeFileSync(path.join(d, "memory.md"), "remember this");
  fs.writeFileSync(path.join(d, "canopies.json"), JSON.stringify({ canopies: [{ id: "desk", color: "#8ab4f8", job: "Runs the day", monoSession: "chat-desk", memory: [path.join(d, "memory.md"), path.join(d, "missing.md")] }] }));
  fs.writeFileSync(path.join(sessions, "chat-desk.jsonl"), JSON.stringify({ seq: 1, ts: "2026-01-01T00:00:00Z", type: "user", text: "hi" }) + "\n");
  fs.writeFileSync(path.join(sessions, "chat-desk.json"), JSON.stringify({ id: "chat-desk" }));
  const habit = (id, canopy, created, text) => {
    fs.writeFileSync(path.join(sessions, `${id}.json`), JSON.stringify({ id, canopy, title: `Run ${id}`, created }));
    fs.writeFileSync(path.join(sessions, `${id}.jsonl`), JSON.stringify({ seq: 1, type: "assistant_text", text }) + "\n");
  };
  habit("h1", "desk", "2026-01-02T00:00:00Z", "All clear\nmore detail");
  habit("h2", "desk", "2026-01-03T00:00:00Z", "Two flags");
  habit("h3", "build", "2026-01-04T00:00:00Z", "other canopy");
  const calls = [];
  const fake = { agents: "[]" };
  let n = 0;
  const run = async (args) => {
    calls.push(args);
    if (args[0] === "--bg") return `backgrounded · abc12${++n}3\n`;
    if (args[0] === "agents") return fake.agents;
    return "";
  };
  let canopies;
  const remote = createRemoteAgents({ file, run, home, overrides: (id) => canopies.runSettings(id) });
  const autoRuns = {};
  const automations = { list: () => [
    { id: "a1", name: "Brief", agent: "desk", owner: "desk", enabled: true, nextDue: "2026-02-02T09:00:00.000Z" },
    { id: "a2", agent: "desk", owner: "desk", enabled: true, nextDue: "2026-02-01T09:00:00.000Z" },
    { id: "a4", canopy: "build", owner: "build", enabled: true, nextDue: "2026-01-15T09:00:00.000Z" },
    { id: "a3", agent: "build", owner: "build", enabled: false, nextDue: "2026-02-01T00:00:00.000Z" },
  ], runs: (id) => autoRuns[id] ?? [] };
  canopies = createCanopies({ file, remote, automations, sessionsDir: sessions, now: () => 1_700_000_000_000 });
  return { d, file, sessions, calls, remote, canopies, fake, login, project, autoRuns };
}

test("list joins cloud agents, canopies.json and automation schedules", async () => {
  const t = setup();
  const l = t.canopies.list();
  assert.deepEqual(l.find((c) => c.id === "desk"), { id: "desk", name: "Desk", job: "Runs the day", color: "#8ab4f8", busy: false, nextRun: "2026-02-01T09:00:00.000Z", chatId: "chat-desk", cwd: t.project, projects: [] });
  assert.deepEqual(l.find((c) => c.id === "build"), { id: "build", name: "Build", job: null, color: null, busy: false, nextRun: "2026-01-15T09:00:00.000Z", chatId: null, cwd: t.project, projects: [] });
  await t.canopies.send("desk", "go");
  assert.equal(t.canopies.list()[0].busy, true);
});

test("chat returns the one ongoing chat plus run cards for that Canopy only", () => {
  const t = setup();
  const c = t.canopies.chat("desk");
  assert.equal(c.chatId, "chat-desk");
  assert.equal(c.events.length, 1);
  assert.deepEqual(c.runs.map((r) => r.sessionId), ["h2", "h1"]);
  assert.deepEqual(c.runs[1], { kind: "season", sessionId: "h1", title: "Run h1", startedAt: "2026-01-02T00:00:00Z", resultLine: "All clear" });
  assert.throws(() => t.canopies.chat("nobody"), { status: 404 });
});

test("messages keep one chat per Canopy and never add a session file", async () => {
  const t = setup();
  const before = fs.readdirSync(t.sessions).sort();
  const a = await t.canopies.send("desk", "first");
  const b = await t.canopies.send("desk", "second");
  assert.equal(a.chatId, "chat-desk");
  assert.equal(b.chatId, "chat-desk");
  assert.deepEqual(fs.readdirSync(t.sessions).sort(), before);
  const ev = fs.readFileSync(path.join(t.sessions, "chat-desk.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(ev.map((e) => [e.seq, e.text]), [[1, "hi"], [2, "first"], [3, "second"]]);
  await assert.rejects(t.canopies.send("desk", "  "), { status: 400 });
});

test("a message starts through remote-agents with the write guard and login check", async () => {
  const t = setup();
  await t.canopies.send("desk", "do it");
  const args = t.calls.find((c) => c[0] === "--bg");
  assert.equal(args.at(-1), "Earlier messages in this chat, oldest first:\n\nUser: hi\n\nNew message:\ndo it");
  const settings = JSON.parse(fs.readFileSync(args[args.indexOf("--settings") + 1], "utf8"));
  assert.ok(settings.hooks.PreToolUse.some((h) => h.hooks?.some((x) => /cloud_write_guard\.py/.test(x.command))));
  const w = setup({ expectEmail: "someone@else.com" });
  await assert.rejects(w.canopies.send("desk", "x"), { status: 409 });
  assert.equal(w.calls.filter((c) => c[0] === "--bg").length, 0);
});

test("dispatch is a message to the target with the sender recorded", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.sessions, "chat-build.jsonl"), "");
  const f = path.join(t.d, "canopies.json");
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  j.canopies.push({ id: "build", monoSession: "chat-build" });
  fs.writeFileSync(f, JSON.stringify(j));
  await t.canopies.dispatch("desk", { to: "build", task: "ship it" });
  assert.equal(t.calls.find((c) => c[0] === "--bg").at(-1), "Task from Desk: ship it");
  const ev = JSON.parse(fs.readFileSync(path.join(t.sessions, "chat-build.jsonl"), "utf8").trim());
  assert.equal(ev.from, "Desk");
  assert.equal(ev.text, "ship it");
  await assert.rejects(t.canopies.dispatch("desk", { to: "desk", task: "x" }), { status: 400 });
  await assert.rejects(t.canopies.dispatch("desk", { to: "ghost", task: "x" }), { status: 404 });
});

test("roots read and write back up the old file; memory returns listed files", () => {
  const t = setup();
  assert.equal(t.canopies.roots("desk").text, "# desk soul");
  t.canopies.writeRoots("desk", "# new soul");
  assert.equal(t.canopies.roots("desk").text, "# new soul");
  const baks = fs.readdirSync(t.d).filter((f) => /^desk\.SOUL\.md\.bak-/.test(f));
  assert.equal(baks.length, 1);
  assert.equal(fs.readFileSync(path.join(t.d, baks[0]), "utf8"), "# desk soul");
  const m = t.canopies.memory("desk").files;
  assert.equal(m[0].text, "remember this");
  assert.equal(m[1].text, null);
  assert.deepEqual(t.canopies.memory("build").files, []);
});

test("update saves name, color, model and effort to canopies.json with a backup first", () => {
  const t = setup();
  const extra = path.join(t.d, "canopies.json");
  const out = t.canopies.update("desk", { name: "Desk 2", color: "#112233", model: "m-2", effort: "low" });
  assert.deepEqual([out.name, out.color, out.model, out.effort, out.job], ["Desk 2", "#112233", "m-2", "low", "Runs the day"]);
  assert.equal(t.canopies.list().find((c) => c.id === "desk").name, "Desk 2");
  const saved = JSON.parse(fs.readFileSync(extra, "utf8")).canopies.find((e) => e.id === "desk");
  assert.equal(saved.monoSession, "chat-desk");
  const baks = fs.readdirSync(t.d).filter((n) => n.startsWith("canopies.json.bak-"));
  assert.equal(baks.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(t.d, baks[0]), "utf8")).canopies[0].color, "#8ab4f8");
});

test("update also writes the map shape and rejects bad values", () => {
  const t = setup();
  fs.writeFileSync(path.join(t.d, "canopies.json"), JSON.stringify({ desk: { color: "#000000", monoSession: "chat-desk" } }));
  t.canopies.update("desk", { color: "#abcdef" });
  assert.equal(JSON.parse(fs.readFileSync(path.join(t.d, "canopies.json"), "utf8")).desk.color, "#abcdef");
  for (const body of [{ color: "red" }, { name: "" }, { effort: 5 }, {}]) assert.throws(() => t.canopies.update("desk", body), { status: 400 });
  assert.throws(() => t.canopies.update("nope", { name: "x" }), { status: 404 });
});

test("reset starts a fresh chat and keeps the old one archived", () => {
  const t = setup();
  const r = t.canopies.reset("desk");
  assert.notEqual(r.chatId, "chat-desk");
  assert.deepEqual(r.archived, ["chat-desk"]);
  assert.deepEqual(t.canopies.chat("desk").events, []);
  assert.equal(t.canopies.chat("desk").chatId, r.chatId);
  assert.ok(fs.existsSync(path.join(t.sessions, "chat-desk.jsonl")), "old chat is kept");
  assert.equal(t.canopies.chat("desk").runs.length, 2, "habit runs stay");
});

test("PUT and reset routes answer over HTTP handlers", async () => {
  const t = setup();
  const res = { code: 0, body: null };
  const json = (_r, code, body) => { res.code = code; res.body = body; };
  const readBody = (_req, _res, cb) => cb({ name: "Routed" });
  t.canopies.handle({ method: "PUT" }, {}, new URL("http://x/api/canopies/desk"), { json, readBody });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(res.body.name, "Routed");
  t.canopies.handle({ method: "POST" }, {}, new URL("http://x/api/canopies/desk/reset"), { json, readBody });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(res.body.archived, ["chat-desk"]);
});

test("a start uses the model and effort saved in canopies.json, else the cloud agent default", async () => {
  const t = setup();
  const flag = (n, f) => { const a = t.calls.filter((c) => c[0] === "--bg")[n]; return a[a.indexOf(f) + 1]; };
  await t.canopies.send("desk", "one");
  assert.deepEqual([flag(0, "--model"), flag(0, "--effort")], ["claude-opus-5-5", "high"]);
  t.canopies.update("desk", { model: "claude-sonnet-5-5", effort: "low" });
  await t.canopies.send("desk", "two");
  assert.deepEqual([flag(1, "--model"), flag(1, "--effort")], ["claude-sonnet-5-5", "low"]);
  await t.remote.start("desk", { prompt: "habit" });
  assert.equal(flag(2, "--model"), "claude-sonnet-5-5");
  await t.canopies.send("build", "other");
  assert.equal(flag(3, "--model"), "claude-opus-5-5");
});

test("projects save as a list and memory files are editable only when listed", () => {
  const t = setup();
  assert.deepEqual(t.canopies.detail("desk").projects, []);
  assert.deepEqual(t.canopies.update("desk", { projects: ["p1", "p2", "p1"] }).projects, ["p1", "p2"]);
  assert.throws(() => t.canopies.update("desk", { projects: "p1" }), { status: 400 });
  const mem = path.join(t.d, "memory.md");
  t.canopies.writeMemory("desk", mem, "changed");
  assert.equal(fs.readFileSync(mem, "utf8"), "changed");
  assert.equal(fs.readdirSync(t.d).filter((f) => f.startsWith("memory.md.bak-")).length, 1);
  assert.throws(() => t.canopies.writeMemory("desk", path.join(t.d, "desk.SOUL.md"), "x"), { status: 400 });
});

// A finished cloud run: `claude agents` reports it done and its transcript sits under the login's projects folder.
function finishRun(t, runId, sessionId, records) {
  t.fake.agents = JSON.stringify([{ id: runId, sessionId, state: "done" }]);
  const dir = path.join(t.login, "projects", fs.realpathSync(t.project).replace(/[^A-Za-z0-9]/g, "-"));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${sessionId}.jsonl`), records.map((r) => JSON.stringify(r)).join("\n") + "\n");
}
const answer = [
  { type: "user", message: { content: "go" } },
  { type: "assistant", message: { content: [{ type: "text", text: "Looking." }, { type: "tool_use", id: "tu1", name: "Read", input: { file_path: "/x" } }] } },
  { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "tu1", content: "file body" }] } },
  { type: "assistant", message: { content: [{ type: "text", text: "All done\nwith detail" }] } },
];
const chatLines = (t) => fs.readFileSync(path.join(t.sessions, "chat-desk.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));

test("a finished run's answer and tool steps land in the Canopy chat once, with a run card", async () => {
  const t = setup();
  const { run } = await t.canopies.send("desk", "go");
  finishRun(t, run.id, "sess-1", answer);
  await t.canopies.sync({ force: true });
  await t.canopies.sync({ force: true });
  const ev = chatLines(t);
  assert.deepEqual(ev.map((e) => e.type), ["user", "user", "assistant_text", "tool_use", "tool_result", "assistant_text"]);
  assert.equal(ev.filter((e) => e.runId === run.id).length, 4, "second sync adds nothing");
  assert.deepEqual(ev.map((e) => e.seq), [1, 2, 3, 4, 5, 6]);
  const card = t.canopies.chat("desk").runs.find((r) => r.sessionId === run.id);
  assert.equal(card.resultLine, "All done");
});

test("a finished run flips busy to false once synced", async () => {
  const t = setup();
  const { run } = await t.canopies.send("desk", "go");
  assert.equal(t.canopies.list()[0].busy, true);
  finishRun(t, run.id, "sess-2", answer);
  await t.canopies.sync({ force: true });
  assert.equal(t.canopies.list()[0].busy, false);
});

test("the sync a poll triggers is throttled", async () => {
  const t = setup();
  await t.canopies.send("desk", "go");
  await t.canopies.sync();
  await t.canopies.sync();
  assert.equal(t.calls.filter((c) => c[0] === "agents").length, 1);
});

test("run cards come from an index that rebuilds when the sessions folder changes", () => {
  const t = setup();
  assert.equal(t.canopies.chat("desk").runs.length, 2);
  fs.writeFileSync(path.join(t.sessions, "h4.json"), JSON.stringify({ id: "h4", canopy: "desk", title: "Run h4", created: "2026-01-05T00:00:00Z" }));
  const future = new Date(Date.now() + 5000);
  fs.utimesSync(t.sessions, future, future);
  assert.deepEqual(t.canopies.chat("desk").runs.map((r) => r.sessionId), ["h4", "h2", "h1"]);
  // Unchanged folder: an edited meta is not re-read.
  fs.writeFileSync(path.join(t.sessions, "h4.json"), JSON.stringify({ id: "h4", canopy: "build", title: "moved", created: "2026-01-05T00:00:00Z" }));
  fs.utimesSync(t.sessions, future, future);
  assert.equal(t.canopies.chat("desk").runs.length, 3, "served from the index");
});

test("B083: a run started before a reset lands in the old chat, not the fresh one", async () => {
  const t = setup();
  const { run } = await t.canopies.send("desk", "go");
  const { chatId } = t.canopies.reset("desk");
  finishRun(t, run.id, "sess-r", answer);
  await t.canopies.sync({ force: true });
  assert.deepEqual(t.canopies.chat("desk").events, []);
  assert.equal(chatLines(t).filter((e) => e.runId === run.id).length, 4);
  assert.ok(chatId);
});

test("B084: a follow-up carries the chat so far, newest kept", async () => {
  const t = setup();
  const { run } = await t.canopies.send("desk", "first question");
  finishRun(t, run.id, "sess-h", answer);
  await t.canopies.sync({ force: true });
  await t.canopies.send("desk", "and then?");
  const prompt = t.calls.filter((c) => c[0] === "--bg").at(-1).at(-1);
  assert.equal(prompt, "Earlier messages in this chat, oldest first:\n\nUser: hi\n\nUser: first question\n\nYou: Looking.\n\nYou: All done\nwith detail\n\nNew message:\nand then?");
});

test("B126: a habit run is not copied into the Canopy chat", async () => {
  const t = setup();
  const r = await t.remote.start("desk", { prompt: "habit", automationId: "a1" });
  finishRun(t, r.id, "sess-a", answer);
  await t.canopies.sync({ force: true });
  assert.deepEqual(chatLines(t).map((e) => e.text), ["hi"]);
});

test("B127: a sync after the runs are settled does not read the chat file", async () => {
  const t = setup();
  const { run } = await t.canopies.send("desk", "go");
  finishRun(t, run.id, "sess-s", answer);
  await t.canopies.sync({ force: true });
  const reads = mock.method(fs, "readFileSync");
  try {
    await t.canopies.sync({ force: true });
    assert.equal(reads.mock.calls.filter((c) => String(c.arguments[0]).endsWith("chat-desk.jsonl")).length, 0);
  } finally { reads.mock.restore(); }
});

test("B128: a Canopy without a chat gets one on its first message", async () => {
  const t = setup();
  const { chatId } = await t.canopies.send("build", "hello");
  assert.ok(chatId);
  assert.equal(t.canopies.list().find((c) => c.id === "build").chatId, chatId);
  assert.deepEqual(t.canopies.chat("build").events.map((e) => [e.type, e.text]), [["user", "hello"]]);
});

test("B251: a Canopy stays busy while an older run is still working", async () => {
  const t = setup();
  const a = await t.canopies.send("desk", "one");
  const b = await t.canopies.send("desk", "two");
  t.fake.agents = JSON.stringify([{ id: a.run.id, state: "running" }, { id: b.run.id, sessionId: "sess-b", state: "done" }]);
  await t.canopies.sync({ force: true });
  assert.equal(t.canopies.list()[0].busy, true);
});

test("R4: messages sent at the same time get distinct sequence numbers", async () => {
  const t = setup();
  await Promise.all([t.canopies.send("desk", "one"), t.canopies.send("desk", "two"), t.canopies.send("desk", "three")]);
  assert.deepEqual(chatLines(t).map((e) => e.seq), [1, 2, 3, 4]);
});

test("R5: a follow-up after an answer longer than the history budget still carries the end of that answer", async () => {
  const t = setup();
  const { run } = await t.canopies.send("desk", "write it all");
  const long = `${"x".repeat(9000)}\nthe last line`;
  finishRun(t, run.id, "sess-long", [{ type: "user", message: { content: "go" } }, { type: "assistant", message: { content: [{ type: "text", text: long }] } }]);
  await t.canopies.sync({ force: true });
  await t.canopies.send("desk", "and then?");
  const prompt = t.calls.filter((c) => c[0] === "--bg").at(-1).at(-1);
  assert.match(prompt, /^Earlier messages in this chat, oldest first:\n\nYou: \.\.\.x+\nthe last line\n\nNew message:\nand then\?$/);
  assert.ok(prompt.length < 8200);
});

test("R6: a run started before startsRun existed still lands in the chat its message went to", async () => {
  const t = setup();
  const run = await t.remote.start("desk", { prompt: "old go" });
  fs.appendFileSync(path.join(t.sessions, "chat-desk.jsonl"), JSON.stringify({ seq: 2, ts: run.startedAt, type: "user", text: "old go" }) + "\n");
  finishRun(t, run.id, "sess-old", answer);
  await t.canopies.sync({ force: true });
  assert.equal(chatLines(t).filter((e) => e.runId === run.id).length, 4);
});

test("writing roots for an agent without a soul is 404", () => {
  const t = setup();
  const j = JSON.parse(fs.readFileSync(t.file, "utf8"));
  delete j.agents[0].soul;
  fs.writeFileSync(t.file, JSON.stringify(j));
  assert.throws(() => t.canopies.writeRoots("desk", "x"), { status: 404 });
  assert.throws(() => t.canopies.roots("desk"), { status: 404 });
});

test("a corrupt canopies.json is not overwritten", () => {
  const t = setup();
  const f = path.join(t.d, "canopies.json");
  fs.writeFileSync(f, "{ not json");
  assert.throws(() => t.canopies.update("desk", { color: "#112233" }), { status: 500 });
  assert.equal(fs.readFileSync(f, "utf8"), "{ not json");
});

test("a run answer event without text is treated as no answer", async () => {
  const t = setup();
  const { run } = await t.canopies.send("desk", "go");
  fs.appendFileSync(path.join(t.sessions, "chat-desk.jsonl"), JSON.stringify({ seq: 9, type: "assistant_text", runId: run.id }) + "\n");
  const card = t.canopies.chat("desk").runs.find((r) => r.sessionId === run.id);
  assert.equal(card.resultLine, "Running");
});

test("Overview runs include the runs of seasons the Canopy owns", () => {
  const t = setup();
  t.autoRuns.a1 = [
    { id: "r2", automationId: "a1", automationName: "Brief", status: "attention", startedAt: "2026-03-02T09:00:00Z", summary: "", error: "API Error: asleep", sessionId: "s2", url: null },
    { id: "r1", automationId: "a1", automationName: "Brief", status: "done", startedAt: "2026-03-01T09:00:00Z", summary: "\nAll clear\nmore", error: null, sessionId: null, url: "https://claude.ai/code/session_1" },
  ];
  t.autoRuns.a4 = [{ id: "r9", automationId: "a4", automationName: "Other", status: "done", startedAt: "2026-03-03T09:00:00Z", summary: "x", sessionId: "s9" }];
  try {
    const cards = t.canopies.chat("desk").runs.filter((r) => r.title === "Brief");
    assert.deepEqual(cards.map((c) => [c.kind, c.sessionId, c.resultLine, c.url]), [
      ["season", "s2", "API Error: asleep", undefined], ["season", "r1", "All clear", "https://claude.ai/code/session_1"],
    ]);
    assert.ok(!t.canopies.chat("desk").runs.some((r) => r.title === "Other"));
  } finally { fs.rmSync(t.d, { recursive: true, force: true }); }
});
