import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { createServer } from "./server.mjs";
import { createAuth } from "./auth.mjs";
import { createNotify, normalize } from "./notify.mjs";

const ROOT = "/tmp/agent-scratch/canopy-f6-tests";
const scratch = () => { fs.mkdirSync(ROOT, { recursive: true }); return fs.mkdtempSync(path.join(ROOT, "t-")); };
const T0 = Date.parse("2026-12-01T12:00:00Z");
const iso = (ms) => new Date(ms).toISOString();

function rig({ now, pre } = {}) {
  const dir = scratch();
  const queueFile = path.join(dir, "notify", "queue.jsonl");
  if (pre !== undefined) { fs.mkdirSync(path.dirname(queueFile), { recursive: true }); fs.writeFileSync(queueFile, pre); }
  const clock = { t: T0 };
  const notify = createNotify({ queueFile, stateFile: path.join(dir, "notify", "state.json"), now: now ?? (() => clock.t) });
  return { dir, queueFile, notify, clock };
}

async function live(opts) {
  const r = rig(opts);
  const secretsDir = path.join(r.dir, "secrets");
  const token = createAuth(secretsDir).accessToken();
  const server = createServer({ dataDir: path.join(r.dir, "events"), sessionsDir: path.join(r.dir, "sessions"), secretsDir, notify: r.notify });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const port = server.address().port;
  const call = (method, p, body, headers = {}) => new Promise((ok, fail) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request({ host: "127.0.0.1", port, method, path: p, headers: { "content-type": "application/json", ...headers } }, (res) => {
      let t = ""; res.on("data", (c) => (t += c)); res.on("end", () => ok({ status: res.statusCode, body: (() => { try { return JSON.parse(t); } catch { return t.slice(0, 80); } })() }));
    });
    req.on("error", fail); req.end(data);
  });
  const stop = async () => { server.closeClients?.(); const c = new Promise((ok) => server.close(ok)); server.closeAllConnections(); await c; };
  return { ...r, call, stop, port, token };
}

test("normalize rejects bad input and fills defaults", () => {
  for (const bad of [null, {}, { source: "a" }, { title: "t" }, { source: "a", title: "t", urgency: "soon" }, { source: "a", title: "t", link: "javascript:x" }, { source: "a", title: "t", actions: [{ id: "nuke", label: "x" }] }, { source: "a", title: "t", body: "x".repeat(1500), title: "t".repeat(200), link: "https://x.test/" + "a".repeat(985), sourceId: "s".repeat(200), dedupeKey: "d".repeat(300), actions: ["open", "snooze", "done", "rerun", "fix", "draft"].map((id) => ({ id, label: "l".repeat(40) })) }])
    assert.throws(() => normalize(bad, () => T0));
  const e = normalize({ source: "s", sourceId: "9", title: "t", body: "b".repeat(2000) }, () => T0);
  assert.equal(e.urgency, "today");
  assert.equal(e.dedupeKey, "s:9");
  assert.equal(e.body.length, 1500);
  assert.equal(e.createdAt, iso(T0));
  assert.deepEqual(e.actions.map((a) => a.id), ["snooze", "done"]);
  const l = normalize({ source: "s", title: "t", link: "https://x.test/a" }, () => T0);
  assert.equal(l.dedupeKey, "https://x.test/a");
  assert.deepEqual(l.actions.map((a) => a.id), ["open", "snooze", "done"]);
});

test("POST then GET through a real server", async () => {
  const s = await live();
  try {
    const bad = await s.call("POST", "/api/notify", { source: "a" });
    assert.equal(bad.status, 400);
    const ok = await s.call("POST", "/api/notify", { source: "ci", sourceId: "1", title: "Build failed", urgency: "now" });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.dedupeKey, "ci:1");
    const got = await s.call("GET", "/api/notify");
    assert.equal(got.status, 200);
    assert.equal(got.body.items.length, 1);
    assert.deepEqual(got.body.counts, { now: 1, today: 0, fyi: 0 });
    assert.equal(got.body.items[0].expiresAt, null);
    assert.equal(got.body.items[0].read, false);
    const st = await s.call("POST", "/api/notify/state", { dedupeKey: "ci:1", op: "read" });
    assert.equal(st.status, 200);
    assert.equal((await s.call("GET", "/api/notify")).body.items[0].read, true);
    assert.equal((await s.call("POST", "/api/notify/state", { dedupeKey: "ci:1", op: "snooze", until: iso(T0 - 1) })).status, 400);
    assert.equal((await s.call("GET", "/api/notifyx")).status, 404);
  } finally { await s.stop(); }
});

test("403 for a proxied request", async () => {
  const s = await live();
  try {
    const r = await s.call("POST", "/api/notify", { source: "a", title: "t" }, { "x-forwarded-for": "100.64.0.9", "x-canopy-token": s.token });
    assert.equal(r.status, 403, JSON.stringify(r));
    assert.equal(r.body.error, "Run actions on the PC that runs Canopy.");
    assert.equal((await s.call("POST", "/api/notify/state", { dedupeKey: "k", op: "read" }, { "x-forwarded-for": "100.64.0.9", "x-canopy-token": s.token })).status, 403);
    assert.equal((await s.call("GET", "/api/notify", undefined, { "x-canopy-token": s.token })).body.items.length, 0);
  } finally { await s.stop(); }
});

test("queue lines written before start are listed", async () => {
  const pre = JSON.stringify({ source: "cron", title: "Backup done", createdAt: iso(T0 - 1000) }) + "\n";
  const s = await live({ pre });
  try {
    const got = await s.call("GET", "/api/notify");
    assert.equal(got.body.items[0].title, "Backup done");
  } finally { await s.stop(); }
});

test("dedupe merges sources, highest urgency, newest text", async () => {
  const { notify } = rig();
  await notify.append({ source: "slack", title: "old", dedupeKey: "k", urgency: "fyi", createdAt: iso(T0 - 5000) });
  await notify.append({ source: "linear", title: "new", dedupeKey: "k", urgency: "now", createdAt: iso(T0 - 1000) });
  await notify.append({ source: "slack", title: "mid", dedupeKey: "k", urgency: "today", createdAt: iso(T0 - 3000) });
  const { items, counts } = notify.list();
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "new");
  assert.equal(items[0].urgency, "now");
  assert.deepEqual(items[0].sources, ["slack", "linear"]);
  assert.equal(items[0].count, 3);
  assert.equal(counts.now, 1);
});

test("sort by urgency then newest", async () => {
  const { notify } = rig();
  await notify.append({ source: "a", title: "fyi", urgency: "fyi", dedupeKey: "1", createdAt: iso(T0 - 1) });
  await notify.append({ source: "a", title: "today old", dedupeKey: "2", createdAt: iso(T0 - 9000) });
  await notify.append({ source: "a", title: "today new", dedupeKey: "3", createdAt: iso(T0 - 100) });
  await notify.append({ source: "a", title: "now", urgency: "now", dedupeKey: "4", createdAt: iso(T0 - 50000) });
  assert.deepEqual(notify.list().items.map((i) => i.title), ["now", "today new", "today old", "fyi"]);
});

test("done hides and a newer event reopens", async () => {
  const { notify, clock } = rig();
  const state = (b) => new Promise((ok) => notify.handle({ method: "POST" }, { }, new URL("http://x/api/notify/state"), { local: true, json: (_r, c, v) => ok([c, v]), readBody: (_q, _s, cb) => cb(b) }));
  await notify.append({ source: "a", title: "t", dedupeKey: "k", createdAt: iso(T0 - 1000) });
  assert.equal((await state({ dedupeKey: "k", op: "done" }))[0], 200);
  assert.equal(notify.list().items.length, 0);
  clock.t = T0 + 1000;
  await notify.append({ source: "a", title: "older", dedupeKey: "k", createdAt: iso(T0 - 500) });
  assert.equal(notify.list().items.length, 0);
  await notify.append({ source: "a", title: "again", dedupeKey: "k", createdAt: iso(T0 + 500) });
  assert.equal(notify.list().items[0].title, "again");
});

test("snooze hides then returns", async () => {
  const { notify, clock } = rig();
  const state = (b) => new Promise((ok) => notify.handle({ method: "POST" }, {}, new URL("http://x/api/notify/state"), { local: true, json: (_r, c, v) => ok([c, v]), readBody: (_q, _s, cb) => cb(b) }));
  await notify.append({ source: "a", title: "t", dedupeKey: "k" });
  assert.equal((await state({ dedupeKey: "k", op: "snooze", until: iso(T0 + 60_000) }))[0], 200);
  let l = notify.list();
  assert.equal(l.items.length, 0);
  assert.equal(l.snoozed, 1);
  clock.t = T0 + 61_000;
  l = notify.list();
  assert.equal(l.items.length, 1);
  assert.equal(l.snoozed, 0);
});

test("expired events are dropped", async () => {
  const { notify, clock } = rig();
  await notify.append({ source: "a", title: "t", dedupeKey: "k", expiresAt: iso(T0 + 1000) });
  assert.equal(notify.list().items.length, 1);
  clock.t = T0 + 1000;
  assert.equal(notify.list().items.length, 0);
});

test("torn last line is skipped and the next append is readable", async () => {
  const good = JSON.stringify({ source: "a", title: "first", dedupeKey: "1" });
  const { notify, queueFile } = rig({ pre: good + '\n{"source":"a","tit' });
  assert.equal(notify.list().items.length, 1);
  await notify.append({ source: "a", title: "second", dedupeKey: "2" });
  assert.deepEqual(notify.list().items.map((i) => i.dedupeKey).sort(), ["1", "2"]);
  assert.equal(fs.readFileSync(queueFile, "utf8").split("\n").filter(Boolean).length, 3);
});

test("unvalidated queue lines are normalized or skipped", () => {
  const { notify } = rig({ pre: '{"source":"a","title":"ok","urgency":"bogus"}\n{"source":"a","title":"fine"}\nnot json\n' });
  assert.deepEqual(notify.list().items.map((i) => i.title), ["fine"]);
});
