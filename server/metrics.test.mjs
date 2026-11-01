import test from "node:test";
import assert from "node:assert/strict";
import { computeMetrics } from "./metrics.mjs";

const now = new Date(2026, 10, 1, 12, 0, 0).getTime();
const at = (minAgo, extraMs = 0) => new Date(now - minAgo * 60000 + extraMs).toISOString();
const tk = (input, output, cacheRead = 0, cacheWrite = 0) => ({ input, output, cacheRead, cacheWrite });

const state = {
  sessions: {
    a: {
      host: "MAIN-PC", status: "working", model: "claude-opus-5-5", tokens: tk(1000000, 100000, 1000000, 0),
      trail: [
        { ts: at(10), kind: "ask" },
        { ts: at(10, 4000), kind: "tool" },
        { ts: at(5), kind: "start", agent_id: "x" },
      ],
      subagents: {
        x: {
          status: "waiting", model: null, tokens: tk(50, 50),
          trail: [
            { ts: at(5), kind: "start", agent_id: "x" },
            { ts: at(3), kind: "ask", agent_id: "x" },
            { ts: at(3, 10000), kind: "message", agent_id: "x" },
          ],
        },
      },
    },
    b: {
      host: "STREAM-PC", status: "done", model: "claude-sonnet-5-5", tokens: tk(200, 300),
      trail: [{ ts: at(200), kind: "tool" }], subagents: {},
    },
  },
};
const sessions = [
  { id: "1", status: "stopped", last: at(30), host: "MAIN-PC" },
  { id: "2", status: "error", last: at(20), host: "STREAM-PC" },
  { id: "3", status: "error", created: new Date(now - 3 * 86400000).toISOString() },
];
const opts = { lessonsText: "- 2026-11-01: a\n- 2026-11-01: b\n- 2026-10-31: c\n", yesterdayTokens: 1000000 };

test("counts and tokens", () => {
  const m = computeMetrics(state, sessions, now, opts);
  assert.equal(m.agentsWorking, 1);
  assert.equal(m.waitingOnYou, 1);
  assert.deepEqual(m.tokensToday.byModel, { "claude-opus-5-5": 1100000, unknown: 100, "claude-sonnet-5-5": 500 });
  assert.equal(m.tokensToday.total, 1100600);
});

test("cost includes cache and rounds to cents; accepts Date", () => {
  const m = computeMetrics(state, sessions, new Date(now), opts);
  // opus: 15 + 7.5 + 1.5 = 24; sonnet adds about 0.005
  assert.equal(m.costToday, 24.01);
});

test("chats and median first reply", () => {
  const m = computeMetrics(state, sessions, now, opts);
  assert.equal(m.chatsFinished, 1);
  assert.equal(m.chatsFailed, 1);
  assert.equal(m.medianFirstReplyMs, 7000);
  assert.equal(computeMetrics({ sessions: {} }, undefined, now, opts).medianFirstReplyMs, null);
});

test("activity buckets", () => {
  const m = computeMetrics(state, sessions, now, opts);
  assert.equal(m.activity.length, 120);
  assert.equal(m.activity[0].t, now - 120 * 60000);
  assert.equal(m.activity.reduce((n, b) => n + b.byHost["MAIN-PC"], 0), 5); // mirrored session entry skipped
  assert.equal(m.activity.reduce((n, b) => n + b.byHost["STREAM-PC"], 0), 0); // outside window
});

test("changes", () => {
  const m = computeMetrics(state, sessions, now, opts);
  assert.equal(m.changes.length, 3);
  assert.deepEqual(m.changes[0], { text: "2 rules added today", value: 2 });
  assert.deepEqual(m.changes[1], { text: "Token use up 10% vs yesterday", value: 10 });
  assert.deepEqual(m.changes[2], { text: "1 failed run on STREAM-PC", value: 1 });
  const none = computeMetrics(state, [], now, { lessonsText: "", yesterdayTokens: null });
  assert.deepEqual(none.changes[1], { text: "No token data from yesterday", value: null });
  assert.deepEqual(none.changes[2], { text: "No failed runs today", value: 0 });
});

const one = (sess) => computeMetrics({ sessions: { s: { host: "MAIN-PC", status: "done", trail: [], subagents: {}, ...sess } } }, [], now, opts);

test("tokensByModel path splits models and prices them", () => {
  const m = one({
    model: "claude-opus-5-5", tokens: tk(2000000, 0),
    tokensByModel: { "claude-opus-5-5": tk(1000000, 0), "claude-sonnet-5-5": tk(1000000, 0) },
  });
  assert.deepEqual(m.tokensToday.byModel, { "claude-opus-5-5": 1000000, "claude-sonnet-5-5": 1000000 });
  assert.equal(m.tokensToday.total, 2000000);
  assert.equal(m.costToday, 18); // 15 + 3, not 30
});

test("fallback path uses model and tokens; zero unknown is dropped", () => {
  const m = one({ model: "claude-haiku-5", tokens: tk(1000000, 0) });
  assert.deepEqual(m.tokensToday.byModel, { "claude-haiku-5": 1000000 });
  assert.equal(m.costToday, 1);
  const u = one({ tokens: tk(0, 0) });
  assert.deepEqual(u.tokensToday.byModel, {});
});

test("mixed session and subagents count each worker once", () => {
  const m = one({
    model: "claude-opus-5-5", tokens: tk(100, 0), tokensByModel: { "claude-opus-5-5": tk(100, 0) },
    subagents: {
      x: { status: "done", tokens: tk(10, 0), tokensByModel: { "claude-sonnet-5-5": tk(10, 0) }, trail: [] },
      y: { status: "done", model: "claude-haiku-5", tokens: tk(1, 0), trail: [] },
    },
  });
  assert.deepEqual(m.tokensToday.byModel, { "claude-opus-5-5": 100, "claude-sonnet-5-5": 10, "claude-haiku-5": 1 });
  assert.equal(m.tokensToday.total, 111);
});

test("cacheWrite1h priced at 2x input; cacheWrite at 1.25x", () => {
  const m = one({ tokensByModel: { "claude-sonnet-5-5": { input: 0, output: 0, cacheRead: 0, cacheWrite: 1000000, cacheWrite1h: 1000000 } } });
  assert.equal(m.costToday, 9.75); // 3.75 + 6
});
