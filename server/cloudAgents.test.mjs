import { test } from "node:test";
import assert from "node:assert/strict";
import { createCloudAgents, mapStatus } from "./cloudAgents.mjs";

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
  const r = await createCloudAgents({ run, now: () => 5 }).list();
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
  const r = await createCloudAgents({ run }).list();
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
  const r = await createCloudAgents({ run }).list();
  assert.equal(r.sources.find((s) => s.source === "github").reachable, false);
});

test("caches within ttl and refreshes after", async () => {
  let t = 0;
  const { run, calls } = fake();
  const c = createCloudAgents({ run, now: () => t, ttlMs: 1000 });
  const a = c.list();
  assert.equal(c.list(), a);
  await a;
  const n = calls.length;
  t = 999; await c.list();
  assert.equal(calls.length, n);
  t = 1000; await c.list();
  assert.ok(calls.length > n);
});
