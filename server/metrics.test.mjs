import test from "node:test";
import assert from "node:assert/strict";
import { computeMetrics } from "./metrics.mjs";
import { dashboardActivity, estimatedCost, isWorking, modelShares, sessionCost, tokenCount, WORKING_WINDOW_MS } from "../web/src/numbers.ts";
import { getPulls, _resetCache } from "./pulls.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "./server.mjs";

const browserBundles = new Map();
async function browserModule(name, globals) {
  if (!browserBundles.has(name)) {
    const { build } = await import("../web/node_modules/esbuild/lib/main.js");
    const bundle = await build({
      entryPoints: [fileURLToPath(new URL(`../web/src/${name}.ts`, import.meta.url))],
      bundle: true, format: "cjs", platform: "browser", write: false,
      plugins: [{ name: "test-hooks", setup(builder) {
        builder.onResolve({ filter: /^react$/ }, () => ({ path: "react", namespace: "test" }));
        builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents:
          ["useState", "useRef", "useEffect", "useMemo", "useCallback", "useSyncExternalStore"].map(name => `export const ${name} = (...args) => hooks.${name}(...args);`).join("\n"),
        }));
      } }],
    });
    browserBundles.set(name, bundle.outputFiles[0].text);
  }
  const module = { exports: {} };
  new Function("module", "exports", ...Object.keys(globals), browserBundles.get(name))(module, module.exports, ...Object.values(globals));
  return module.exports;
}

const settle = () => new Promise(resolve => setImmediate(resolve));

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
  machines: [{ name: "MAIN-PC", label: "Main", local: true }, { name: "STREAM-PC", label: "Stream", local: false }],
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
    use(60 * 26, "claude-opus-5-5", 9999999, 0), // 10:00 yesterday, inside the same-hours window
    use(60 * 14, "claude-opus-5-5", 5, 0), // 22:00 yesterday, after this time yesterday
    dup,
    { ...dup, ts: at(29) },
    use(28, undefined, 7, 0, {}, { session_id: "t", message: { model: "claude-haiku-5" } }),
  ];
  const m = computeMetrics({ sessions: {} }, [], now, { ...opts, events: ev, yesterdayTokens: undefined });
  assert.deepEqual(m.tokensToday.byModel, { "claude-opus-5-5": 1000, "claude-haiku-5": 7 });
  assert.equal(m.changes[1].value, -100); // yesterday 9999999, today 1007
});

test("yesterday comparison uses the same events", () => {
  const ev = [use(60 * 26, "claude-opus-5-5", 500, 0), use(60 * 14, "claude-opus-5-5", 700, 0), use(30, "claude-opus-5-5", 1000, 0)];
  const m = computeMetrics({ sessions: {} }, [], now, { ...opts, events: ev, yesterdayTokens: undefined });
  assert.deepEqual(m.changes[1], { text: "Token use up 100% vs this time yesterday", value: 100 });
});

test("cost includes cache and rounds to cents; accepts Date", () => {
  const m = computeMetrics(state, sessions, new Date(now), opts);
  // Uses the same list prices as the client, including cached reads.
  assert.equal(m.costToday, 6.2);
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
  assert.equal(m.activity[0].t, now - 119 * 60000);
  assert.equal(m.activity.reduce((n, b) => n + (b.byHost["MAIN-PC"] ?? 0), 0), 5); // mirrored session entry skipped
  assert.equal(m.activity.reduce((n, b) => n + (b.byHost["STREAM-PC"] ?? 0), 0), 0); // outside window
});

test("activity buckets count any host name", () => {
  const laptop = { sessions: { l: { host: "LAPTOP-X", status: "done", subagents: {}, trail: [{ ts: at(5), kind: "tool" }, { ts: at(6), kind: "say" }] } } };
  const m = computeMetrics(laptop, [], now, opts);
  assert.equal(m.activity.reduce((n, b) => n + (b.byHost["LAPTOP-X"] ?? 0), 0), 2);
});

test("idle activity buckets stay stable within a minute and include current activity", () => {
  const current = { sessions: { active: { host: 'MAIN-PC', status: 'idle', trail: [{ ts: at(0, 500), kind: 'say' }] } } };
  const first = computeMetrics(current, [], now + 1000, opts).activity;
  const next = computeMetrics(current, [], now + 11000, opts).activity;
  assert.deepEqual(first, next);
  assert.equal(first.at(-1).byHost['MAIN-PC'], 1);
});

test("changes", () => {
  const m = computeMetrics(state, sessions, now, opts);
  assert.equal(m.changes.length, 4);
  assert.deepEqual(m.changes[0], { text: "2 rules added today", value: 2 });
  assert.deepEqual(m.changes[1], { text: "Token use up 10% vs this time yesterday", value: 10 });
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

test("corrections queue comes from config; null skips the rules-changed line", () => {
  const base = { ...opts, correctionsText: undefined };
  assert.equal(computeMetrics(state, sessions, now, { ...base, correctionsQueue: null }).changes.length, 3);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "metrics-cq-"));
  const file = path.join(dir, "queue.md");
  fs.writeFileSync(file, "### C-9 | 2026-11-01 10:00 | approved\n");
  try {
    assert.deepEqual(computeMetrics(state, sessions, now, { ...base, correctionsQueue: file }).changes[3], { text: "1 rule changed today", value: 1 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("activity buckets start with the configured machines", () => {
  const m = computeMetrics({ sessions: {} }, [], now, { ...opts, machines: [{ name: "LAPTOP", label: "Laptop", local: true }] });
  assert.deepEqual(m.activity[0].byHost, { LAPTOP: 0 });
});

const one = (ev) => computeMetrics({ sessions: {} }, [], now, { ...opts, events: ev });

test("per-model sums split models and price them", () => {
  const m = one([use(5, "claude-opus-5-5", 1000000, 0), use(4, "claude-sonnet-5-5", 1000000, 0)]);
  assert.deepEqual(m.tokensToday.byModel, { "claude-opus-5-5": 1000000, "claude-sonnet-5-5": 1000000 });
  assert.equal(m.tokensToday.total, 2000000);
  assert.equal(m.costToday, 6); // 4 + 2
});

test("model-less usage falls to unknown", () => {
  const m = one([use(4, undefined, 10, 0, {}, { session_id: "other" })]);
  assert.deepEqual(m.tokensToday.byModel, { unknown: 10 });
});

test("cacheWrite1h priced at 2x input; cacheWrite at 1.25x", () => {
  const m = one([use(5, "claude-sonnet-5-5", 0, 0, { cache_creation_input_tokens: 2000000, cache_creation: { ephemeral_1h_input_tokens: 1000000 } })]);
  assert.equal(m.costToday, 6.5); // 2.5 (5m) + 4 (1h)
});

test("working requires working status and activity within thirty minutes", () => {
  // A step up to 5 s newer than the UI's 1 s clock tick still counts (worker-only chats dropped out of Working on every step).
  for (const age of [0, -1, -5_000, WORKING_WINDOW_MS - 1, WORKING_WINDOW_MS]) {
    assert.equal(isWorking({ status: "working", last_seen: new Date(now - age).toISOString() }, now), true);
  }
  for (const age of [WORKING_WINDOW_MS + 1, -5_001]) {
    assert.equal(isWorking({ status: "working", last_seen: new Date(now - age).toISOString() }, now), false);
  }
  for (const status of ["idle", "waiting", "done", "ended", "stale"]) {
    assert.equal(isWorking({ status, last_seen: at(1) }, now), false);
  }
  assert.equal(isWorking({ status: "working", last_seen: "invalid" }, now), false);
  assert.equal(isWorking({ status: "working" }, now), false);
  assert.equal(isWorking({ status: "working", updated: at(1) }, now), true);
  assert.equal(isWorking({ status: "working", started: at(31), trail: [{ ts: at(1) }] }, now), true);
});

test("metrics apply the same freshness rule to each session and subagent", () => {
  const workerState = { sessions: {
    old: { status: "working", last_seen: at(31), subagents: { fresh: { status: "working", started: at(1) } } },
    active: { status: "working", last_seen: at(1), subagents: {
      abandoned: { status: "working", started: at(31) },
      waiting: { status: "waiting", started: at(31) },
    } },
  } };
  const m = computeMetrics(workerState, [], now, opts);
  assert.equal(m.agentsWorking, 2);
  assert.equal(m.waitingOnYou, 1);
});

test("waiting includes hook notifications and engine input requests once per chat", () => {
  const hooks = { sessions: {
    'MAIN-PC:hook': { host: 'MAIN-PC', session_id: 'hook', status: 'waiting', last_seen: at(40), subagents: {
      child: { status: 'waiting', started: at(1) },
    } },
    'MAIN-PC:crew': { host: 'MAIN-PC', session_id: 'crew', status: 'idle', last_seen: at(1), subagents: {
      child: { status: 'waiting', started: at(1) },
    } },
  } };
  const engines = [
    { id: 'same', claudeSessionId: 'hook', status: 'idle', last: at(0) },
    { id: 'input', status: 'waiting', last: at(1) },
    { id: 'finished', status: 'stopped', last: at(1) },
  ];
  const m = computeMetrics(hooks, engines, now, opts);
  assert.equal(m.waitingOnYou, 3);
  assert.equal(dashboardActivity(hooks, engines, now).chats.find(chat => chat.key === 'MAIN-PC:hook').status, 'waiting');
});

test("metrics merge live workers with hooks and use the shared working window", () => {
  const hooks = { sessions: {
    'MAIN-PC:a': { host: 'MAIN-PC', session_id: 'a', status: 'working', last_seen: at(2), subagents: {
      fresh: { status: 'working', started: at(50), last_seen: at(1) },
      old: { status: 'working', last_seen: at(31) },
    } },
  } };
  const engines = [
    { id: 'same', claudeSessionId: 'a', status: 'running', last: at(1) },
    { id: 'new', host: 'STREAM-PC', status: 'running', last: at(30) },
    { id: 'old', status: 'running', last: at(31) },
    { id: 'done', status: 'idle', last: at(1) },
  ];
  const m = computeMetrics(hooks, engines, now, opts);
  assert.equal(m.agentsWorking, 3);
  assert.equal(m.waitingOnYou, 0);
  assert.deepEqual(dashboardActivity(hooks, engines, now).workingHosts, ['MAIN-PC', 'STREAM-PC']);
});

test("working uses the newest activity even with an older last_seen or unordered trail", () => {
  assert.equal(isWorking({ status: 'working', last_seen: at(40), trail: [{ ts: at(1) }, { ts: at(45) }] }, now), true);
});

test("model shares include Fable and unknown models in the full denominator", () => {
  const shares = modelShares({ 'claude-opus-5-5': 200, 'claude-sonnet-5-5': 100, 'claude-haiku-5-5': 443, 'claude-fable-5-1': 157, other: 100 });
  assert.equal(shares.length, 5);
  assert.equal(shares.find(share => share.model === 'claude-fable-5-1').percent, 15.7);
  assert.equal(shares.reduce((sum, share) => sum + share.percent, 0), 100);
  assert.deepEqual(modelShares({ zero: 0 }), [{ model: 'zero', tokens: 0, percent: 0 }]);
});

test("estimated costs include cache reads and both write TTLs at each model's prices", () => {
  const tokens = { input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 1e6, cacheWrite1h: 1e6 };
  assert.equal(estimatedCost("claude-opus-5-5", tokens), 37.2);
  assert.equal(estimatedCost("claude-sonnet-5-5", tokens), 18.6);
  assert.equal(estimatedCost("claude-haiku-5-5", tokens), 0.935);
  assert.equal(estimatedCost("claude-opus-5-5-20261101", tokens), 37.2);
  assert.equal(estimatedCost("unknown", tokens), 18.6);
  assert.equal(estimatedCost(null), 0);
  assert.ok(Math.abs(estimatedCost("claude-opus-5-5", tokens, {
    "claude-opus-5-5": tokens, "claude-sonnet-5-5": tokens,
  }) - 55.8) < 1e-9);
  assert.ok(Math.abs(sessionCost({ model: "claude-opus-5-5", tokens, subagents: {
    child: { model: "claude-sonnet-5-5", tokens },
  } }) - 55.8) < 1e-9);
});

test("token totals include cache writes and exclude only cache reads", () => {
  assert.equal(tokenCount({ input: 2, output: 3, cacheRead: 1000, cacheWrite: 5, cacheWrite1h: 7 }), 17);
  assert.equal(tokenCount(), 0);
  const m = one([use(5, "claude-sonnet-5-5", 2, 3, {
    cache_read_input_tokens: 1000, cache_creation_input_tokens: 12,
    cache_creation: { ephemeral_1h_input_tokens: 7 },
  })]);
  assert.equal(m.tokensToday.total, 17);
  assert.equal(m.tokensToday.excludesCacheReads, true);
  assert.equal(tokenCount(m.tokensToday.tokensByModel["claude-sonnet-5-5"]), 17);
  assert.equal(m.costToday, Math.round(estimatedCost(null, null, m.tokensToday.tokensByModel) * 100) / 100);
});

test("pull refreshes are shared, stale results return immediately after five minutes", async t => {
  _resetCache();
  t.after(_resetCache);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now });
  let release;
  let calls = 0;
  let gate = Promise.resolve();
  const runner = async (args) => { if (args[0] === "api") return "me\n"; calls++; await gate; return "[]"; };
  await Promise.all(Array.from({ length: 12 }, () => getPulls({}, runner)));
  assert.equal(calls, 2);
  t.mock.timers.tick(300_001);
  gate = new Promise(resolve => { release = resolve; });
  assert.deepEqual(await getPulls({}, runner), { pulls: [], owner: "me" });
  await getPulls({}, runner);
  assert.equal(calls, 4);
  release();
  await new Promise(resolve => setImmediate(resolve));
  await getPulls({}, runner);
  assert.equal(calls, 4);
});

test("pull refresh stops waiting at five seconds", async t => {
  _resetCache();
  t.after(_resetCache);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now });
  let signal;
  const pending = getPulls({}, (_, options) => { signal = options.signal; return new Promise(() => {}); });
  t.mock.timers.tick(5000);
  assert.deepEqual(await pending, { pulls: [], owner: null });
  assert.equal(signal.aborted, true);
});

test("state and bounded event queries reuse compressed responses and invalidate after a hook", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-queries-"));
  const ts = new Date().toISOString();
  const events = Array.from({ length: 2105 }, (_, n) => ({
    ts, host: "MAIN-PC", session_id: "target", event: "AssistantText", text: `message ${n} ${"content ".repeat(100)}`,
  }));
  events.push({ ts, host: "MAIN-PC", session_id: "target", agent_id: "child", event: "AssistantText", text: "child activity" });
  events.push({ ts, host: "STREAM-PC", session_id: "other", event: "SessionStart" });
  fs.writeFileSync(path.join(dir, `${ts.slice(0, 10)}.jsonl`), events.map(e => JSON.stringify(e)).join("\n") + "\n");
  const server = createServer({ dataDir: dir });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const first = await fetch(`${base}/api/state`, { headers: { "accept-encoding": "gzip" } });
    const etag = first.headers.get("etag");
    assert.equal(first.headers.get("content-encoding"), "gzip");
    const body = await first.text();
    assert.ok(Number(first.headers.get("content-length")) < Buffer.byteLength(body));
    assert.equal((await fetch(`${base}/api/state`, { headers: { "if-none-match": etag } })).status, 304);
    const query = new URLSearchParams({ since: ts, offset: "0", host: "MAIN-PC", session_id: "target", agent_id: "", limit: "2001" });
    const pages = await Promise.all(Array.from({ length: 12 }, () => fetch(`${base}/api/events?${query}`)));
    assert.equal(new Set(pages.map(r => r.headers.get("etag"))).size, 1);
    const rows = await pages[0].json();
    assert.equal(rows.length, 2000);
    assert.ok(rows.every(row => !row.agent_id));
    assert.equal(rows[0].text, events[0].text);
    query.set("offset", pages[0].headers.get("x-events-offset"));
    const tail = await (await fetch(`${base}/api/events?${query}`)).json();
    assert.equal(tail.length, 105);
    assert.equal(tail[0].text, events[2000].text);
    await Promise.all(pages.slice(1).map(r => r.arrayBuffer()));
    const oldQueryTag = pages[0].headers.get("etag");
    await fetch(`${base}/hooks/UserPromptSubmit`, {
      method: "POST", headers: { "content-type": "application/json", "x-agent-host": "MAIN-PC" },
      body: JSON.stringify({ session_id: "target", prompt: "next" }),
    });
    await server.flush();
    const next = await fetch(`${base}/api/state`);
    assert.notEqual(next.headers.get("etag"), etag);
    assert.equal((await next.json()).sessions["MAIN-PC:target"].status, "working");
    query.set("offset", "0");
    const updated = await fetch(`${base}/api/events?${query}`);
    assert.notEqual(updated.headers.get("etag"), oldQueryTag);
    await updated.arrayBuffer();
  } finally {
    server.closeClients();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("polling shares one loop per route and pauses while hidden or unsubscribed", async t => {
  const document = new EventTarget();
  document.hidden = false;
  document.querySelector = () => null;
  const calls = [];
  const { sharedPollStore } = await browserModule("api", {
    location: { search: "" }, document,
    fetch: async url => { calls.push(url); return new Response("{}"); },
  });
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now });
  const stops = [];
  for (const route of ["sessions", "titles", "metrics"]) {
    const store = sharedPollStore(`api/${route}`, 1);
    assert.equal(sharedPollStore(`/api/${route}`, 1), store);
    for (let i = 0; i < 12; i++) stops.push(store.subscribe(() => {}));
  }
  t.after(() => stops.forEach(stop => stop()));
  await settle();
  const counts = () => ["sessions", "titles", "metrics"].map(route => calls.filter(url => url === `api/${route}`).length);
  assert.deepEqual(counts(), [1, 1, 1]);
  t.mock.timers.tick(4999);
  await settle();
  assert.deepEqual(counts(), [1, 1, 1]);
  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(counts(), [2, 1, 1]);
  t.mock.timers.tick(5000);
  await settle();
  assert.deepEqual(counts(), [3, 1, 2]);
  t.mock.timers.tick(20_000);
  await settle();
  assert.deepEqual(counts(), [4, 2, 3]);
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(60_000);
  await sharedPollStore("api/sessions", 1).refresh();
  await settle();
  assert.deepEqual(counts(), [4, 2, 3]);
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  assert.deepEqual(counts(), [5, 3, 4]);
  stops.forEach(stop => stop());
  t.mock.timers.tick(60_000);
  await settle();
  assert.deepEqual(counts(), [5, 3, 4]);
});

test("event pages preserve the timestamp offset and always request at most 2000 events", async () => {
  const queries = [];
  const ts = at(1);
  const event = { ts, host: "MAIN-PC", session_id: "target", event: "AssistantText" };
  const { listEvents } = await browserModule("api", {
    location: { search: "" },
    fetch: async url => {
      const query = new URL(url, "http://test").searchParams;
      queries.push(query);
      return new Response(JSON.stringify(queries.length === 1 ? Array(2000).fill(event) : [event]), {
        headers: { "x-events-offset": queries.length === 1 ? "2000" : "2001" },
      });
    },
  });
  const first = await listEvents({ since: at(2), offset: "0" }, { session_id: "target", agent_id: "", limit: "9000" });
  const next = await listEvents(first.cursor, { session_id: "target", agent_id: "" });
  assert.deepEqual(next.cursor, { since: ts, offset: "2001" });
  assert.equal(queries[1].get("since"), ts);
  assert.equal(queries[1].get("offset"), "2000");
  assert.ok(queries.every(query => query.get("limit") === "2000" && query.get("session_id") === "target" && query.get("agent_id") === ""));
});

test("live history catches up after reconnect from its last fetched cursor", async () => {
  const values = [];
  const effects = [];
  let slot = 0;
  let mounted = false;
  const hooks = {
    useState(initial) {
      const i = slot++;
      if (!mounted) values[i] = typeof initial === "function" ? initial() : initial;
      return [values[i], next => { values[i] = typeof next === "function" ? next(values[i]) : next; }];
    },
    useRef(initial) {
      const i = slot++;
      if (!mounted) values[i] = { current: initial };
      return values[i];
    },
    useEffect(fn) { if (!mounted) effects.push(fn); },
    useMemo(fn) { return fn(); },
    useCallback(fn) { return fn; },
  };
  let stream;
  class EventSource extends EventTarget { constructor() { super(); stream = this; } close() {} }
  const document = new EventTarget();
  document.hidden = false;
  document.querySelector = () => null;
  const event = (ts, text) => ({ ts, host: "MAIN-PC", session_id: "s", event: "AssistantText", text });
  const first = event(new Date().toISOString(), "first");
  const missed = event(new Date(Date.parse(first.ts) + 1).toISOString(), "missed");
  const queries = [];
  const { useLive } = await browserModule("useLive", {
    hooks, document, location: { search: "" }, EventSource,
    fetch: async url => {
      queries.push(new URL(url, "http://test").searchParams);
      return new Response(JSON.stringify([queries.length === 1 ? first : missed]), { headers: { "x-events-offset": "1" } });
    },
  });
  const render = () => { slot = 0; return useLive(); };
  let view = render();
  mounted = true;
  const cleanup = effects.map(fn => fn()).filter(Boolean);
  try {
    await view.fetchEvents();
    view = render();
    assert.deepEqual(view.events, [first]);
    stream.dispatchEvent(new MessageEvent("state", { data: JSON.stringify({ sessions: {}, updated: first.ts }) }));
    await settle();
    assert.equal(queries[1].get("since"), first.ts);
    assert.equal(queries[1].get("offset"), "1");
    assert.deepEqual(render().events, [first, missed]);
  } finally {
    cleanup.forEach(fn => fn());
  }
});

test("a chat with several finished turns counts once, and a CLI chat that ended today counts", () => {
  const logs = ["r1", "r2", "r3"].map((r, i) => ({ type: "result", session_id: "multi", ts: at(30 - i), subtype: "success" }));
  const ended = {
    sessions: {
      "MAIN-PC:cli": { host: "MAIN-PC", session_id: "cli", status: "ended", last_seen: at(10), trail: [], subagents: {} },
      "MAIN-PC:own": { host: "MAIN-PC", session_id: "own-claude", status: "ended", last_seen: at(10), trail: [], subagents: {} },
      "MAIN-PC:old": { host: "MAIN-PC", session_id: "old", status: "ended", last_seen: at(60 * 24), trail: [], subagents: {} },
    },
  };
  const m = computeMetrics(ended, [{ id: "multi", claudeSessionId: "own-claude", host: "MAIN-PC" }], now, { ...opts, sessionLogs: logs });
  assert.equal(m.chatsFinished, 2);
});

test("the metrics file cache keeps only the files the last call read", async () => {
  const { _cachedFiles } = await import("./metrics.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-metrics-"));
  const events = path.join(root, "events");
  const sessionsDir = path.join(root, "sessions");
  fs.mkdirSync(events); fs.mkdirSync(sessionsDir);
  const before = { data: process.env.CANOPY_DATA, sessions: process.env.CANOPY_SESSIONS };
  process.env.CANOPY_DATA = events;
  process.env.CANOPY_SESSIONS = sessionsDir;
  try {
    const day = (ms) => path.join(events, `${new Date(ms).toISOString().slice(0, 10)}.jsonl`);
    const t0 = Date.UTC(2026, 9, 1, 12);
    for (const d of [0, 1, 2, 3, 4, 5]) fs.writeFileSync(day(t0 + d * 86400000), "{}\n");
    computeMetrics({ sessions: {} }, [], t0 + 86400000, { lessonsText: "", correctionsText: "" });
    computeMetrics({ sessions: {} }, [], t0 + 4 * 86400000, { lessonsText: "", correctionsText: "" });
    assert.ok(!_cachedFiles().includes(day(t0)), "a day file outside the window is dropped");
    assert.ok(_cachedFiles().includes(day(t0 + 4 * 86400000)));
  } finally {
    for (const [k, v] of [["CANOPY_DATA", before.data], ["CANOPY_SESSIONS", before.sessions]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
