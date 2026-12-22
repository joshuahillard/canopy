import { test } from "node:test";
import assert from "node:assert/strict";
import { createCloudAgents, mapStatus } from "./cloudAgents.mjs";

// No test reaches the network or the real key.
const noFetch = async () => { throw new Error("no network in tests"); };
const make = (o) => createCloudAgents({ codexList: async () => JSON.parse(await (o?.run ?? fake().run)("codex", [])), run: fake().run, cursorKey: async () => null, fetch: noFetch, ...o });

const ghOut = JSON.stringify([
  { databaseId: 1, displayTitle: "daily", status: "completed", conclusion: "success", createdAt: "2026-11-03T06:00:00Z", updatedAt: "2026-11-03T06:01:00Z", url: "u1" },
  { databaseId: 2, displayTitle: "now", status: "in_progress", conclusion: "", createdAt: "2026-11-03T07:00:00Z", updatedAt: "2026-11-03T07:00:10Z", url: "u2" },
]);
const codexOut = JSON.stringify({ tasks: [{ id: "t1", title: "fix", status: "ready", created_at: "2026-11-03T05:00:00Z" }], cursor: null });
const commitsOut = JSON.stringify([
  { sha: "abc", html_url: "c1", commit: { message: "reports 2026-11-03\nbody", author: { name: "Claude", date: "2026-11-03T04:00:00Z" } } },
  { sha: "def", html_url: "c2", commit: { message: "facts MAIN-PC", author: { name: "joshuahillard4", date: "2026-11-03T03:00:00Z" } } },
]);
const fake = (over = {}) => {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push(cmd);
    if (over[cmd]) return over[cmd](args);
    if (cmd === "gh") return args[0] === "api" ? commitsOut : ghOut;
    if (cmd === "codex") return codexOut;
    throw new Error("not found");
  };
  return { run, calls };
};

test("status mapping", () => {
  assert.equal(mapStatus("completed", "success"), "success");
  assert.equal(mapStatus("completed", "failure"), "failed");
  assert.equal(mapStatus("in_progress", ""), "running");
  assert.equal(mapStatus("queued"), "queued");
  assert.equal(mapStatus("weird"), "unknown");
});

test("parses github and codex runs, newest first", async () => {
  const { run } = fake();
  const r = await make({ run, now: () => 5 }).list();
  assert.equal(r.generatedAt, 5);
  assert.deepEqual(r.runs.map((x) => x.id), ["gh:joshuahillard/agent-ops:2", "gh:joshuahillard/agent-ops:1", "codex:t1", "routine:joshuahillard/agent-ops:abc"]);
  const done = r.runs.find((x) => x.id.endsWith(":1"));
  assert.equal(done.status, "success");
  assert.equal(done.durationMs, 60_000);
  assert.equal(done.tokens, null);
  assert.equal(r.runs[0].status, "running");
  assert.equal(r.runs[0].durationMs, null);
  assert.equal(r.runs[2].status, "success");
});

test("one source failing does not fail the others", async () => {
  const { run } = fake({ codex: async () => { throw new Error("not logged in"); } });
  const r = await make({ run }).list();
  const codex = r.sources.find((s) => s.source === "codex");
  assert.equal(codex.reachable, false);
  assert.equal(codex.note, "not logged in");
  assert.equal(r.sources.find((s) => s.source === "github").reachable, true);
  assert.equal(r.runs.length, 3);
  assert.equal(r.runs.find((x) => x.source === "claude").name, "reports 2026-11-03");
  assert.equal(r.sources.find((s) => s.source === "cursor").reachable, false);
});

test("bad JSON marks the source unreachable", async () => {
  const { run } = fake({ gh: async () => "not json" });
  const r = await make({ run }).list();
  assert.equal(r.sources.find((s) => s.source === "github").reachable, false);
});

test("caches within ttl and refreshes after", async () => {
  let t = 0;
  const { run, calls } = fake();
  const c = make({ run, now: () => t, ttlMs: 1000 });
  const a = c.list();
  assert.equal(c.list(), a);
  await a;
  const n = calls.length;
  t = 999; await c.list();
  assert.equal(calls.length, n);
  t = 1000; await c.list();
  assert.ok(calls.length > n);
});

const KEY = "key_secret_123";
const cursorFetch = (over = {}) => {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ url, auth: init.headers.Authorization });
    const body = over[url] ?? {
      "https://api.cursor.com/v1/agents?limit=20": { items: [
        { id: "bc-1", name: "Add README", status: "IDLE", url: "https://cursor.com/agents/bc-1", createdAt: "2026-11-03T10:00:00Z", latestRunId: "run-1" },
        { id: "bc-2", name: "Fix tests", status: "ACTIVE", url: "https://cursor.com/agents/bc-2", createdAt: "2026-11-03T11:00:00Z", latestRunId: "run-2" },
      ] },
      "https://api.cursor.com/v1/agents/bc-1": { id: "bc-1", repos: [{ url: "https://github.com/joshuahillard/canopy", startingRef: "main" }] },
      "https://api.cursor.com/v1/agents/bc-1/runs/run-1": { status: "FINISHED", createdAt: "2026-11-03T10:01:00Z", durationMs: 90_000 },
      "https://api.cursor.com/v1/agents/bc-2": { id: "bc-2", repos: [] },
      "https://api.cursor.com/v1/agents/bc-2/runs/run-2": { status: "RUNNING", createdAt: "2026-11-03T11:01:00Z" },
    }[url];
    if (typeof body === "number") return { ok: false, status: body, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => body };
  };
  return { fetch, seen };
};

test("Cursor cloud agents map to runs with repo, status, start, duration and link", async () => {
  const { fetch, seen } = cursorFetch();
  const r = await make({ run: fake().run, cursorKey: async () => KEY, fetch }).list();
  const src = r.sources.find((s) => s.source === "cursor");
  assert.equal(src.reachable, true);
  const [b2, b1] = ["cursor:bc-2", "cursor:bc-1"].map((id) => r.runs.find((x) => x.id === id));
  assert.deepEqual({ ...b1 }, { id: "cursor:bc-1", name: "Add README", source: "cursor", status: "success", startedAt: Date.parse("2026-11-03T10:01:00Z"), durationMs: 90_000, repo: "joshuahillard/canopy", url: "https://cursor.com/agents/bc-1", tokens: null, cost: null });
  assert.equal(b2.status, "running");
  assert.equal(b2.durationMs, null);
  assert.equal(b2.repo, null);
  assert.ok(seen.every((c) => c.auth === `Bearer ${KEY}` && c.url.startsWith("https://api.cursor.com/v1/agents")));
});

test("a rejected Cursor key marks the source unreachable without the key in the note", async () => {
  const { fetch } = cursorFetch({ "https://api.cursor.com/v1/agents?limit=20": 401 });
  const r = await make({ run: fake().run, cursorKey: async () => KEY, fetch }).list();
  const src = r.sources.find((s) => s.source === "cursor");
  assert.equal(src.reachable, false);
  assert.match(src.note, /401/);
  assert.ok(!JSON.stringify(r).includes(KEY));
});

test("no Cursor key says so and makes no request", async () => {
  const { fetch, seen } = cursorFetch();
  const r = await make({ run: fake().run, fetch }).list();
  assert.equal(r.sources.find((s) => s.source === "cursor").note, "CURSOR_API_KEY is not set");
  assert.equal(seen.length, 0);
});

test("Cursor run states map to the shared status set", () => {
  for (const [s, want] of [["FINISHED", "success"], ["ERROR", "failed"], ["CANCELLED", "failed"], ["EXPIRED", "failed"], ["CREATING", "running"], ["RUNNING", "running"], ["WAITING_FOR_BACKGROUND_WORK", "running"]]) assert.equal(mapStatus(s), want, s);
});

test("cursor transport failure returns a fixed note with no error text", async () => {
  const fetch = async () => { throw new Error("connect failed sk-secret"); };
  const r = await make({ cursorKey: async () => "sk-secret-key-1234", fetch }).list();
  const cur = r.sources.find((s) => s.source === "cursor");
  assert.equal(cur.note, "Cursor could not be reached.");
  assert.ok(!JSON.stringify(r).includes("sk-secret"));
});

test("cursor 401 keeps its message", async () => {
  const fetch = async () => ({ ok: false, status: 401 });
  const r = await make({ cursorKey: async () => "good-key-12345", fetch }).list();
  assert.match(r.sources.find((s) => s.source === "cursor").note, /key not accepted/);
});

test("malformed cursor key is never sent", async () => {
  let called = 0;
  const fetch = async () => { called++; return { ok: true, json: async () => ({ items: [] }) }; };
  const r = await make({ cursorKey: async () => "abcdefgh\nX-Evil: 1", fetch }).list();
  assert.equal(called, 0);
  assert.equal(r.sources.find((s) => s.source === "cursor").reachable, false);
  assert.ok(!JSON.stringify(r).includes("Evil"));
});

test("Codex with no ChatGPT sign-in is unavailable without a failed run", async () => {
  const diagnostic = "Sign in to Codex with ChatGPT to read cloud tasks";
  const { run } = fake({ codex: async () => { throw new Error(diagnostic); } });
  const cloudAgents = make({ run });
  const result = await cloudAgents.list();
  const source = result.sources.find((s) => s.source === "codex");
  assert.equal(source.unsupported, true);
  assert.equal(source.note, diagnostic);
  const { readCloud } = await import("./infraSources.mjs");
  const cards = await readCloud({ cloudAgents });
  const card = cards.find((c) => c.source === "codex");
  assert.equal(card.status, "unknown");
  assert.equal(card.red, false);
  assert.equal(card.lastRunAt, null);
  assert.deepEqual(card.runs, []);
  assert.equal(card.detail, `Cloud task status unavailable: ${diagnostic}`);
});

test("retry re-reads one source and swaps its result into the listing", async () => {
  let fail = true;
  const calls = [];
  const gh = async (args) => { calls.push(args[0]); if (fail && args[0] === "run") throw new Error("gh: HTTP 502"); return args[0] === "api" ? commitsOut : ghOut; };
  const a = make({ run: fake({ gh }).run });
  const first = await a.list();
  assert.equal(first.sources.find((s) => s.source === "github").reachable, false);
  fail = false;
  assert.deepEqual(await a.retry("github"), { ok: true, note: null });
  const after = await a.list();
  assert.equal(after.sources.find((s) => s.source === "github").reachable, true);
  assert.ok(after.runs.some((r) => r.source === "github"));
  assert.equal(after.sources.find((s) => s.source === "codex").reachable, true, "other sources are not re-read");
  assert.deepEqual(await a.retry("nope"), { ok: false, note: "unknown source" });
});
