import test from "node:test";
import assert from "node:assert/strict";
import { computeMetrics, CORRECTIONS_QUEUE_PATH } from "./metrics.mjs";

const now = new Date(2026, 10, 1, 12, 0, 0).getTime();
const at = (minAgo, extraMs = 0) => new Date(now - minAgo * 60000 + extraMs).toISOString();

const state = {
  sessions: {
    a: {
      host: "MAIN-PC", status: "working",
      trail: [
        { ts: at(10), kind: "ask" },
        { ts: at(10, 4000), kind: "tool" },
        { ts: at(5), kind: "start", agent_id: "x" },
      ],
      subagents: {
        x: {
          status: "waiting",
          trail: [
            { ts: at(5), kind: "start", agent_id: "x" },
            { ts: at(3), kind: "ask", agent_id: "x" },
            { ts: at(3, 10000), kind: "say", agent_id: "x" },
          ],
        },
      },
    },
    b: { host: "STREAM-PC", status: "done", trail: [{ ts: at(200), kind: "tool" }], subagents: {} },
  },
};
const sessions = [
  { id: "1", status: "stopped", last: at(30), host: "MAIN-PC" },
  { id: "2", status: "error", last: at(20), host: "STREAM-PC" },
];

// Raw AssistantText hook event.
const use = (min, model, input, output, usage = {}, ev = {}) => ({
  event: "AssistantText", host: "MAIN-PC", session_id: "s", ts: at(min), model, message_id: `m${min}-${model}-${input}`,
  usage: { input_tokens: input, output_tokens: output, ...usage }, ...ev,
});
const events = [
  use(30, "claude-opus-5-5", 1000000, 100000, { cache_read_input_tokens: 1000000 }),
  use(20, "claude-sonnet-5-5", 200, 300),
  use(10, undefined, 50, 50), // inherits the sonnet model seen earlier for this session
];
const logs = [
  { type: "result", session_id: "1", ts: at(25), isError: false },
  { type: "result", session_id: "2", ts: at(15), subtype: "error_during_execution" },
  { type: "result", session_id: "1", ts: at(5), is_error: true },
  { type: "result", session_id: "1", ts: at(60 * 24), subtype: "success" }, // yesterday
];
const opts = {
  lessonsText: "- 2026-11-01: a\n- 2026-11-01: b\n- 2026-10-31: c\n",
  yesterdayTokens: 1000000, events, sessionLogs: logs, correctionsText: "",
};

test("counts and tokens", () => {
  const m = computeMetrics(state, sessions, now, opts);
  assert.equal(m.agentsWorking, 1);
  assert.equal(m.waitingOnYou, 1);
  assert.deepEqual(m.tokensToday.byModel, { "claude-opus-5-5": 1100000, "claude-sonnet-5-5": 600 });
  assert.equal(m.tokensToday.total, 1100600);
});

test("tokens ignore yesterday and dedupe by message_id; message.model works", () => {
  const dup = use(30, "claude-opus-5-5", 1000, 0);
  const ev = [
    use(60 * 14, "claude-opus-5-5", 9999999, 0), // 22:00 yesterday
    dup,
    { ...dup, ts: at(29) },
    use(28, undefined, 7, 0, {}, { session_id: "t", message: { model: "claude-haiku-5" } }),
  ];
  const m = computeMetrics({ sessions: {} }, [], now, { ...opts, events: ev, yesterdayTokens: undefined });
  assert.deepEqual(m.tokensToday.byModel, { "claude-opus-5-5": 1000, "claude-haiku-5": 7 });
  assert.equal(m.changes[1].value, -100); // yesterday 9999999, today 1007
});

test("yesterday comparison uses the same events", () => {
  const ev = [use(60 * 14, "claude-opus-5-5", 500, 0), use(30, "claude-opus-5-5", 1000, 0)];
  const m = computeMetrics({ sessions: {} }, [], now, { ...opts, events: ev, yesterdayTokens: undefined });
  assert.deepEqual(m.changes[1], { text: "Token use up 100% vs yesterday", value: 100 });
});

test("cost includes cache and rounds to cents; accepts Date", () => {
  const m = computeMetrics(state, sessions, new Date(now), opts);
  // opus: 15 + 7.5 + 1.5 = 24; sonnet adds about 0.005
  assert.equal(m.costToday, 24.01);
});

test("chats finished and failed come from today's session result events", () => {
  const m = computeMetrics(state, sessions, now, opts);
  assert.equal(m.chatsFinished, 1);
  assert.equal(m.chatsFailed, 2);
});

test("median first reply is ask to the next assistant text only", () => {
  const m = computeMetrics(state, sessions, now, opts);
  assert.equal(m.medianFirstReplyMs, 10000); // session ask has no reply; x asks, says 10 s later
  const withSay = { sessions: { s: { host: "MAIN-PC", status: "done", subagents: {}, trail: [
    { ts: at(10), kind: "ask" }, { ts: at(10, 1000), kind: "tool" }, { ts: at(10, 2000), kind: "message" }, { ts: at(10, 5000), kind: "say" },
  ] } } };
  assert.equal(computeMetrics(withSay, [], now, opts).medianFirstReplyMs, 5000);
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
  assert.equal(m.changes.length, 4);
  assert.deepEqual(m.changes[0], { text: "2 rules added today", value: 2 });
  assert.deepEqual(m.changes[1], { text: "Token use up 10% vs yesterday", value: 10 });
  assert.deepEqual(m.changes[3], { text: "0 rules changed today", value: 0 });
  const none = computeMetrics(state, [], now, { lessonsText: "", yesterdayTokens: null, events: [], sessionLogs: [], correctionsText: "" });
  assert.deepEqual(none.changes[1], { text: "No token data from yesterday", value: null });
  assert.deepEqual(none.changes[2], { text: "No failed runs today", value: 0 });
});

test("failed runs by machine come from session results and the sessions list", () => {
  const m = computeMetrics(state, sessions, now, opts);
  assert.equal(m.changes[2].text, "1 failed run on STREAM-PC, 1 failed run on MAIN-PC");
  assert.equal(m.changes[2].value, 2);
});

test("rules changed counts approved or added entries dated today", () => {
  const text = [
    "# Corrections Queue", "## Entries",
    "### C-1 | 2026-11-01 16:18 | dismissed", "- Quote: x",
    "### C-2 | 2026-11-01 16:27 | pending", "- Status: pending",
    "### C-3 | 2026-10-31 09:00 | pending", "- Status: approved 2026-11-01",
    "### C-4 | 2026-10-30 09:00 | approved", "- Status: approved 2026-10-31",
    "### C-5 | 2026-11-01 10:00 | added",
    "### C-6 | 2026-11-01 11:00 | pending", "- Status: rejected",
  ].join("\n");
  const m = computeMetrics(state, sessions, now, { ...opts, correctionsText: text });
  assert.deepEqual(m.changes[3], { text: "2 rules changed today", value: 2 });
  const one = computeMetrics(state, sessions, now, { ...opts, correctionsText: "### C-9 | 2026-11-01 10:00 | approved" });
  assert.equal(one.changes[3].text, "1 rule changed today");
});

test("corrections path constant is exported", () => {
  assert.match(CORRECTIONS_QUEUE_PATH, /Corrections Queue\.md$/);
});

const one = (ev) => computeMetrics({ sessions: {} }, [], now, { ...opts, events: ev });

test("per-model sums split models and price them", () => {
  const m = one([use(5, "claude-opus-5-5", 1000000, 0), use(4, "claude-sonnet-5-5", 1000000, 0)]);
  assert.deepEqual(m.tokensToday.byModel, { "claude-opus-5-5": 1000000, "claude-sonnet-5-5": 1000000 });
  assert.equal(m.tokensToday.total, 2000000);
  assert.equal(m.costToday, 18); // 15 + 3
});

test("model-less usage falls to unknown", () => {
  const m = one([use(4, undefined, 10, 0, {}, { session_id: "other" })]);
  assert.deepEqual(m.tokensToday.byModel, { unknown: 10 });
});

test("cacheWrite1h priced at 2x input; cacheWrite at 1.25x", () => {
  const m = one([use(5, "claude-sonnet-5-5", 0, 0, { cache_creation_input_tokens: 2000000, cache_creation: { ephemeral_1h_input_tokens: 1000000 } })]);
  assert.equal(m.costToday, 9.75); // 3.75 (5m) + 6 (1h)
});
