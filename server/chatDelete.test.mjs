import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer } from "./server.mjs";
import { deleteChat, guardTranscript } from "./chatDelete.mjs";
import { localName } from "./setup.mjs";

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), "cd-"));
const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
const close = (s) => { s.closeClients(); s.closeAllConnections(); return new Promise((r) => s.close(r)); };

test("path guard", () => {
  const d = scratch();
  try {
    const root = path.join(d, "projects");
    const evil = path.join(d, "projects-evil");
    fs.mkdirSync(path.join(root, "p"), { recursive: true });
    fs.mkdirSync(evil);
    const ok = path.join(root, "p", "a.jsonl");
    fs.writeFileSync(ok, "{}\n");
    fs.writeFileSync(path.join(evil, "b.jsonl"), "{}\n");
    fs.writeFileSync(path.join(root, "p", "c.txt"), "x");
    assert.equal(guardTranscript(ok, [root]).real, fs.realpathSync(ok));
    assert.equal(guardTranscript(path.join(root, "p", "gone.jsonl"), [root]), null);
    assert.throws(() => guardTranscript(path.join(root, "p", "..", "..", "projects-evil", "b.jsonl"), [root]), { status: 400 });
    assert.throws(() => guardTranscript(path.join(evil, "b.jsonl"), [root]), { status: 400 });
    assert.throws(() => guardTranscript(path.join(root, "p", "c.txt"), [root]), { status: 400 });
    assert.throws(() => guardTranscript(root, [root]), { status: 400 });
    const link = path.join(root, "p", "link.jsonl");
    try {
      fs.symlinkSync(path.join(evil, "b.jsonl"), link);
      assert.throws(() => guardTranscript(link, [root]), { status: 400 });
    } catch (e) { if (e.code !== "EPERM") throw e; }
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test("POST /api/chats/delete removes transcript and subagent folder", async () => {
  const d = scratch();
  const prev = process.env.CLAUDE_PROJECTS;
  const proj = path.join(d, "projects");
  process.env.CLAUDE_PROJECTS = proj;
  const server = createServer({ dataDir: path.join(d, "data"), sessionsDir: path.join(d, "sessions") });
  const port = await listen(server);
  try {
    fs.mkdirSync(path.join(proj, "p", "s9", "subagents"), { recursive: true });
    const tp = path.join(proj, "p", "s9.jsonl");
    fs.writeFileSync(tp, "{}\n");
    fs.writeFileSync(path.join(proj, "p", "s9", "subagents", "a.jsonl"), "{}\n");
    const host = localName();
    const hook = await fetch(`http://127.0.0.1:${port}/hooks/UserPromptSubmit`, { method: "POST", headers: { "content-type": "application/json", "x-agent-host": host }, body: JSON.stringify({ session_id: "s9", cwd: "/x", prompt: "hi", transcript_path: tp }) });
    assert.equal(hook.status, 200);
    const del = (key) => fetch(`http://127.0.0.1:${port}/api/chats/delete`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) });
    assert.equal((await del("nope:zzz")).status, 404);
    const r = await del(`${host}:s9`);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.equal(j.removed.length, 2);
    assert.equal(fs.existsSync(tp), false);
    assert.equal(fs.existsSync(path.join(proj, "p", "s9")), false);
    const again = await del(`${host}:s9`);
    assert.equal(again.status, 200, "a local transcript that is already gone counts as deleted");
    assert.deepEqual((await again.json()).removed, []);
    // B062: the server stops listing the chat, now and after a restart that replays its logged events.
    const listed = async (p) => Object.keys((await (await fetch(`http://127.0.0.1:${p}/api/state`)).json()).sessions);
    assert.ok(!(await listed(port)).includes(`${host}:s9`));
    const events = await (await fetch(`http://127.0.0.1:${port}/api/events?limit=50`)).json();
    assert.ok(!events.some((e) => e.session_id === "s9"));
    const second = createServer({ dataDir: path.join(d, "data"), sessionsDir: path.join(d, "sessions") });
    const port2 = await listen(second);
    try { assert.ok(!(await listed(port2)).includes(`${host}:s9`)); } finally { await close(second); }
  } finally {
    await close(server);
    if (prev === undefined) delete process.env.CLAUDE_PROJECTS; else process.env.CLAUDE_PROJECTS = prev;
    fs.rmSync(d, { recursive: true, force: true });
  }
});

function fixture() {
  const d = scratch();
  const root = path.join(d, "projects");
  fs.mkdirSync(path.join(root, "p"), { recursive: true });
  const transcript = (id) => { const f = path.join(root, "p", `${id}.jsonl`); fs.writeFileSync(f, "{}\n"); return f; };
  const removed = [];
  const hostedList = [];
  const sessions = {
    list: () => hostedList,
    get: (id) => { const s = hostedList.find((x) => x.id === id); if (!s) throw new Error("no"); return { session: s, transcript: [] }; },
    remove: (id) => removed.push(id),
  };
  return { d, root, transcript, removed, hostedList, sessions };
}

test("deleting the old machine's row of a moved chat leaves the hosted chat on the new machine", () => {
  const f = fixture();
  try {
    f.hostedList.push({ id: "h1", claudeSessionId: "s1", host: "B" });
    const state = { sessions: { "A:s1": { session_id: "s1", host: "A", transcript_path: f.transcript("s1") } } };
    deleteChat({ key: "A:s1", state, sessions: f.sessions, localName: "A", roots: [f.root] });
    assert.deepEqual(f.removed, []);
  } finally { fs.rmSync(f.d, { recursive: true, force: true }); }
});

test("a session id of . never removes the project folder", () => {
  const f = fixture();
  try {
    const state = { sessions: { "A:.": { session_id: ".", host: "A", transcript_path: f.transcript("x") } } };
    deleteChat({ key: "A:.", state, sessions: f.sessions, localName: "A", roots: [f.root] });
    assert.equal(fs.existsSync(path.join(f.root, "p")), true);
  } finally { fs.rmSync(f.d, { recursive: true, force: true }); }
});

test("deleting a Canopy-hosted chat also removes its Claude transcript", () => {
  const f = fixture();
  try {
    f.hostedList.push({ id: "h1", claudeSessionId: "s1", host: "A" });
    const tp = f.transcript("s1");
    const state = { sessions: { "A:s1": { session_id: "s1", host: "A", transcript_path: tp } } };
    const r = deleteChat({ key: "live:h1", state, sessions: f.sessions, localName: "A", roots: [f.root] });
    assert.equal(fs.existsSync(tp), false);
    assert.deepEqual(f.removed, ["h1"]);
    assert.equal(r.removed.length, 2);
  } finally { fs.rmSync(f.d, { recursive: true, force: true }); }
});

test("a chat whose transcript is on another machine still answers 409", () => {
  const f = fixture();
  try {
    const state = { sessions: { "B:s2": { session_id: "s2", host: "B", transcript_path: "/elsewhere/s2.jsonl" } } };
    assert.throws(() => deleteChat({ key: "B:s2", state, sessions: f.sessions, localName: "A", roots: [f.root] }), { status: 409 });
  } finally { fs.rmSync(f.d, { recursive: true, force: true }); }
});

test("inherited object keys are unknown chats (404)", () => {
  const f = fixture();
  try {
    for (const key of ["constructor", "__proto__", "toString"]) {
      assert.throws(() => deleteChat({ key, state: { sessions: {} }, sessions: f.sessions, localName: "A", roots: [f.root] }), { status: 404 });
    }
  } finally { fs.rmSync(f.d, { recursive: true, force: true }); }
});
