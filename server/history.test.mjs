import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer } from "./server.mjs";
import { createHistory } from "./history.mjs";
import { cli } from "./setup.mjs";
import { scanUsage, _resetUsage } from "./usage.mjs";

const SCRATCH = path.join(os.tmpdir(), "fresh-scratch", `history-${process.pid}`);
after(() => { _resetUsage(); fs.rmSync(SCRATCH, { recursive: true, force: true }); });

const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
const close = (s) => { s.closeClients(); s.closeAllConnections(); return new Promise((r) => s.close(r)); };
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const ev = (session_id, event, ts, extra = {}) => ({ host: "MAIN-PC", session_id, event, ts, cwd: "C:/x/proj", ...extra });
const writeDay = (dir, events) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${new Date().toISOString().slice(0, 10)}.jsonl`), events.map((e) => JSON.stringify(e)).join("\n") + "\n");
};
const get = async (port, p) => (await fetch(`http://127.0.0.1:${port}${p}`)).json();
const post = (port, event, body) => fetch(`http://127.0.0.1:${port}/hooks/${event}`, { method: "POST", headers: { "content-type": "application/json", "x-agent-host": "MAIN-PC" }, body: JSON.stringify(body) });
const put = (port, body) => fetch(`http://127.0.0.1:${port}/api/setup`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("createHistory: first event or ts_source decides when a chat started", () => {
  let since = null;
  const h = createHistory({ since: () => since });
  h.note(ev("a", "SessionStart", "2026-11-01T10:00:00.000Z"));
  h.note(ev("a", "Stop", "2026-11-03T10:00:00.000Z"));
  h.note(ev("b", "AssistantText", "2026-11-03T10:00:00.000Z", { ts_source: "2026-10-01T00:00:00.000Z" }));
  assert.equal(h.visibleKey("MAIN-PC:a"), true, "no cutoff shows everything");
  since = "2026-11-02T00:00:00.000Z";
  assert.equal(h.visibleKey("MAIN-PC:a"), false);
  assert.equal(h.visibleKey("MAIN-PC:b"), false, "a replayed transcript line keeps its original time");
  assert.equal(h.visibleKey("MAIN-PC:new"), true);
  assert.equal(h.visibleCreated("2026-11-01T00:00:00.000Z"), false);
  assert.equal(h.visibleCreated("2026-11-03T00:00:00.000Z"), true);
});

test("setup: historySince accepts now, a date, or null and shows in the view", async () => {
  const dir = path.join(SCRATCH, "setup");
  const server = createServer({ dataDir: path.join(dir, "events"), sessionsDir: path.join(dir, "sessions") });
  const port = await listen(server);
  try {
    assert.equal((await get(port, "/api/setup")).historySince, null);
    const r = await (await put(port, { historySince: "now" })).json();
    assert.ok(Date.parse(r.historySince) > Date.now() - 5000);
    assert.equal((await put(port, { historySince: "nonsense" })).status, 400);
    assert.equal((await (await put(port, { historySince: null })).json()).historySince, null);
  } finally { await close(server); }
});

test("two quick cutoff changes rebuild one after the other without an error", async () => {
  const dir = path.join(SCRATCH, "race");
  const server = createServer({ dataDir: path.join(dir, "events"), sessionsDir: path.join(dir, "sessions") });
  const port = await listen(server);
  const errors = [];
  const onError = (e) => errors.push(e);
  process.on("unhandledRejection", onError);
  try {
    await Promise.all([put(port, { historySince: "now" }), put(port, { historySince: null }), put(port, { historySince: "now" })]);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(errors, []);
  } finally { process.off("unhandledRejection", onError); await close(server); }
});

test("every chat list drops chats from before the cutoff, keeps newer ones, and a new chat appears", async () => {
  const dir = path.join(SCRATCH, "lists");
  const data = path.join(dir, "events");
  const sessionsDir = path.join(dir, "sessions");
  writeDay(data, [
    ev("old1", "SessionStart", ago(3_600_000), { source: "startup" }),
    ev("old1", "UserPromptSubmit", ago(3_590_000), { prompt: "needle in old chat" }),
    ev("old1", "Stop", ago(3_580_000), { last_assistant_message: "needle reply" }),
  ]);
  fs.mkdirSync(sessionsDir, { recursive: true });
  fs.writeFileSync(path.join(sessionsDir, "canopy-old.json"), JSON.stringify({ id: "canopy-old", cwd: dir, status: "stopped", created: ago(3_600_000), last: ago(3_000_000), title: "old canopy chat", archived: false, claudeSessionId: null, note: null }));
  const titler = { titles: () => ({ "MAIN-PC:old1": "Old title", "MAIN-PC:fresh1": "Fresh title" }), scan() {} };
  const server = createServer({ dataDir: data, sessionsDir, titler });
  const port = await listen(server);
  try {
    assert.ok((await get(port, "/api/state")).sessions["MAIN-PC:old1"], "visible before the cutoff");
    assert.equal((await get(port, "/api/sessions")).sessions.length, 1);
    assert.equal((await get(port, "/api/search?q=needle")).chats.length, 1);
    assert.ok((await get(port, "/api/events?session_id=old1")).length > 0);

    assert.equal((await put(port, { historySince: "now" })).status, 200);
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(Object.keys((await get(port, "/api/state")).sessions), [], "state");
    assert.equal((await get(port, "/api/sessions")).sessions.length, 0, "Canopy chats");
    assert.equal((await get(port, "/api/search?q=needle")).chats.length, 0, "search");
    assert.equal((await get(port, "/api/events?session_id=old1")).length, 0, "events by chat");
    assert.deepEqual(await get(port, "/api/titles"), { "MAIN-PC:fresh1": "Fresh title" }, "titles");
    const metrics = await get(port, "/api/metrics");
    assert.equal(metrics.agentsWorking, 0, "dashboard live counts");

    // A late event for the old chat stays hidden; a brand new chat shows.
    await post(port, "Stop", { session_id: "old1", cwd: "C:/x/proj", last_assistant_message: "late needle" });
    await post(port, "UserPromptSubmit", { session_id: "fresh1", cwd: "C:/x/proj", prompt: "needle in new chat" });
    await server.flush();
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(Object.keys((await get(port, "/api/state")).sessions), ["MAIN-PC:fresh1"]);
    assert.deepEqual((await get(port, "/api/search?q=needle")).chats.map((c) => c.session_id), ["fresh1"]);
  } finally { await close(server); }

  // The cutoff lives in canopy.json, so a restart on the same data still hides the old chat.
  const again = createServer({ dataDir: data, sessionsDir, titler });
  const port2 = await listen(again);
  try {
    assert.deepEqual(Object.keys((await get(port2, "/api/state")).sessions), ["MAIN-PC:fresh1"]);
    assert.equal((await get(port2, "/api/sessions")).sessions.length, 0);
  } finally { await close(again); }
});

test("an old transcript replayed after the cutoff stays hidden, a new prompt shows", async () => {
  const dir = path.join(SCRATCH, "replay");
  const data = path.join(dir, "events");
  fs.mkdirSync(data, { recursive: true });
  const titler = { titles: () => ({ "MAIN-PC:replayed": "Replayed title", "MAIN-PC:brandnew": "Brand new title" }), scan() {} };
  const server = createServer({ dataDir: data, sessionsDir: path.join(dir, "sessions"), titler });
  const port = await listen(server);
  try {
    assert.equal((await put(port, { historySince: "now" })).status, 200);
    await post(port, "AssistantText", { session_id: "replayed", cwd: "C:/x/proj", text: "replayneedle", ts_source: ago(86_400_000) });
    await post(port, "UserPromptSubmit", { session_id: "brandnew", cwd: "C:/x/proj", prompt: "replayneedle new" });
    await server.flush();
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(Object.keys((await get(port, "/api/state")).sessions), ["MAIN-PC:brandnew"], "state");
    assert.deepEqual(await get(port, "/api/titles"), { "MAIN-PC:brandnew": "Brand new title" }, "titles");
    assert.deepEqual((await get(port, "/api/search?q=replayneedle")).chats.map((c) => c.session_id), ["brandnew"], "search");
  } finally { await close(server); }
});

test("usage: chats from before the cutoff are flagged old, totals are unchanged", async () => {
  const dir = path.join(SCRATCH, "usage");
  const claudeRoot = path.join(dir, "claude", "proj");
  fs.mkdirSync(claudeRoot, { recursive: true });
  const t = new Date(2026, 10, 1, 9).getTime();
  const line = (id, ms) => JSON.stringify({ type: "assistant", timestamp: new Date(ms).toISOString(), cwd: "C:/p", message: { model: "claude-opus-5-5", id: `m${id}`, role: "assistant", content: [], usage: { input_tokens: 1000, output_tokens: 100 } } });
  fs.writeFileSync(path.join(claudeRoot, "oldchat.jsonl"), line("a", t) + "\n");
  fs.writeFileSync(path.join(claudeRoot, "newchat.jsonl"), line("b", t + 6 * 3_600_000) + "\n");
  const opts = { claudeRoot: path.join(dir, "claude"), codexRoot: path.join(dir, "codex"), cachePath: path.join(dir, "cache.json"), now: t + 8 * 3_600_000 };
  _resetUsage();
  const all = await scanUsage(opts);
  const cut = await scanUsage({ ...opts, historySince: new Date(t + 3 * 3_600_000).toISOString() });
  const sum = (r) => r.days.reduce((n, d) => n + Object.values(d.byModel).reduce((m, x) => m + x.tokens, 0), 0);
  assert.equal(sum(cut), sum(all));
  const rows = Object.fromEntries(cut.days.flatMap((d) => Object.entries(d.bySession)));
  assert.equal(rows.oldchat.old, true);
  assert.equal(rows.newchat.old, undefined);
  assert.equal(Object.values(all.days[0].bySession).some((x) => x.old), false);
});

test("CLI: writes canopy.json when no server answers", async () => {
  const dir = path.join(SCRATCH, "cli");
  fs.mkdirSync(dir, { recursive: true });
  const prev = process.env.CANOPY_CONFIG;
  process.env.CANOPY_CONFIG = path.join(dir, "canopy.json");
  const out = [];
  try {
    assert.equal(await cli(["--history-since", "now", "--url", "http://127.0.0.1:1"], { log: (m) => out.push(m) }), 0);
    assert.ok(Date.parse(JSON.parse(fs.readFileSync(process.env.CANOPY_CONFIG, "utf8")).historySince) > 0);
    assert.equal(await cli(["--history-since", "off", "--url", "http://127.0.0.1:1"], { log: (m) => out.push(m) }), 0);
    assert.equal(JSON.parse(fs.readFileSync(process.env.CANOPY_CONFIG, "utf8")).historySince, undefined);
    assert.equal(await cli([], { log: (m) => out.push(m) }), 2);
  } finally { if (prev === undefined) delete process.env.CANOPY_CONFIG; else process.env.CANOPY_CONFIG = prev; }
});
