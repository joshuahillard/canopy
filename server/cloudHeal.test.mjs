import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { classify, createCloudHealer, DELAYS_MS, MAX_ATTEMPTS } from "./cloudHeal.mjs";
import { createNotify } from "./notify.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-heal-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("classification table: transient causes retry, credentials and unclear causes wait for Josh", () => {
  const table = [
    ["Codex cloud listing timed out", true],
    ["Codex cloud connection failed", true],
    ["Cursor could not be reached.", true],
    ["Cursor API answered 502", true],
    ["gh: HTTP 503: Service Unavailable", true],
    ["API rate limit exceeded", true],
    ["Codex cloud listing rejected (HTTP 429, gRPC 8)", true],
    ["CURSOR_API_KEY is not set", false],
    ["Cursor API answered 401 (key not accepted)", false],
    ["Codex sign-in refresh failed; sign in to Codex again", false],
    ["Sign in to Codex with ChatGPT to read cloud tasks", false],
    ["gh: HTTP 403: Resource not accessible", false],
    ["gh auth login required", false],
    ["Invalid Codex cloud response", false],
    ["failed", false],
    ["", false],
  ];
  for (const [note, retry] of table) assert.equal(classify(note).retry, retry, note);
});

const harness = ({ notes, now0 = 1_000_000 } = {}) => {
  const clock = { t: now0 };
  const calls = { retry: [], refresh: 0 };
  let sources = [{ source: "codex", label: "Codex cloud tasks", reachable: false, note: notes?.codex ?? "Codex cloud listing timed out" }, { source: "github", label: "GitHub Actions", reachable: true, note: "3 runs" }];
  let runs = [];
  const cloudAgents = {
    list: async () => ({ sources, runs }),
    retry: async (s) => { calls.retry.push(s); const next = results.shift() ?? { ok: false, note: "Codex cloud listing timed out" }; if (next.ok) sources = sources.map((x) => (x.source === s ? { ...x, reachable: true, note: "1 run" } : x)); return next; },
  };
  const results = [];
  let fleetOk = true;
  const cloudFleet = { list: async () => ({ ok: fleetOk, note: fleetOk ? undefined : "git log timed out", needs: [], agents: [], generatedAt: clock.t }), refresh() { calls.refresh++; fleetOk = true; } };
  const file = path.join(tmp, `heal-${Math.random()}.json`);
  const healer = createCloudHealer({ cloudAgents, cloudFleet, file, now: () => clock.t });
  return { healer, clock, calls, results, setRuns: (r) => { runs = r; }, breakFleet: () => { fleetOk = false; }, file };
};

test("a transient failure is re-read with backoff, capped at three, then waits for Josh", async () => {
  const h = harness();
  await h.healer.sweep();
  assert.deepEqual(h.calls.retry, ["codex"]);
  assert.match(h.healer.handled()[0].line, /^Retrying, 1 of 3/);
  await h.healer.sweep();
  assert.equal(h.calls.retry.length, 1, "no second try before the backoff passes");
  h.clock.t += DELAYS_MS[0];
  await h.healer.sweep();
  h.clock.t += DELAYS_MS[1];
  await h.healer.sweep();
  assert.equal(h.calls.retry.length, MAX_ATTEMPTS);
  const [row] = h.healer.handled();
  assert.equal(row.state, "needs-josh");
  assert.match(row.line, /^Retried 3 times, still failing\. Needs you/);
  const saved = JSON.parse(fs.readFileSync(h.file, "utf8")).items["source:codex"];
  assert.equal(saved.attempts.length, 3, "every attempt is recorded");
});

test("a retry that works clears the problem and says how many tries it took", async () => {
  const h = harness();
  h.results.push({ ok: false, note: "Codex cloud listing timed out" }, { ok: true, note: "1 run" });
  await h.healer.sweep();
  h.clock.t += DELAYS_MS[0];
  await h.healer.sweep();
  const [row] = h.healer.handled();
  assert.equal(row.state, "fixed");
  assert.equal(row.line, "Retried 2 times, fixed");
  assert.deepEqual(h.healer.attention({ fleet: { needs: [], generatedAt: h.clock.t } }), []);
});

test("a credential problem is not retried and shows for Josh", async () => {
  const h = harness({ notes: { codex: "Codex sign-in refresh failed; sign in to Codex again" } });
  await h.healer.sweep();
  assert.deepEqual(h.calls.retry, []);
  const items = h.healer.attention({ fleet: { needs: [], generatedAt: h.clock.t } });
  assert.equal(items.length, 1);
  assert.match(items[0].title, /Codex cloud tasks is not readable/);
});

test("a failed run is listed for Josh and never re-run", async () => {
  const h = harness({ notes: { codex: "CURSOR_API_KEY is not set" } });
  h.setRuns([{ id: "gh:r:1", name: "deploy", source: "github", status: "failed", startedAt: h.clock.t - 3_600_000, repo: "r", url: "https://github.com/r/actions/runs/1" }, { id: "gh:r:0", name: "old", source: "github", status: "failed", startedAt: h.clock.t - 3 * 86_400_000, url: "" }]);
  await h.healer.sweep();
  const run = h.healer.attention({ fleet: { needs: [], generatedAt: h.clock.t } }).find((i) => i.dedupeKey === "cloud:run:gh:r:1");
  assert.ok(run);
  assert.equal(h.healer.attention({ fleet: { needs: [], generatedAt: h.clock.t } }).some((i) => i.dedupeKey === "cloud:run:gh:r:0"), false);
  assert.deepEqual(h.calls.retry, [], "no run is retried and no source read happens for a run");
});

test("a fleet read that fails transiently is re-read and clears", async () => {
  const h = harness({ notes: { codex: "x" } });
  h.breakFleet();
  await h.healer.sweep();
  const fleet = h.healer.handled().find((x) => x.key === "fleet");
  assert.equal(fleet.line, "Retried 1 time, fixed");
  assert.equal(h.calls.refresh, 1);
});

test("cloud needs-Josh items reach the notify list with agent, kind and a link to the report; the count equals the list", () => {
  const h = harness();
  const fleet = { vault: "/v", generatedAt: 5_000, agents: [{ name: "Board hygiene", lastAt: 4_000 }], needs: [
    { id: "b1", title: "Move 5 cards to Done", kind: "approval", severity: "high", agent: "Board hygiene", context: "", due: null, report: "20 Outputs/Cloud/x/r.md" },
    { id: "g1", title: "Voice profile missing", kind: "gap", severity: "med", agent: "Board hygiene", context: "", due: null, report: null },
  ] };
  const extra = h.healer.attention({ fleet });
  const notify = createNotify({ queueFile: path.join(tmp, "q.jsonl"), stateFile: path.join(tmp, "s.json"), now: () => 10_000 });
  const list = notify.list(extra);
  assert.equal(list.items.length, 2);
  const [first] = list.items;
  assert.equal(first.urgency, "now");
  assert.match(first.title, /^Board hygiene: Move 5 cards/);
  assert.match(first.body, /^Approval waiting on Board hygiene/);
  assert.match(first.link, /^obsidian:\/\/open\?path=/);
  assert.deepEqual(first.actions.map((a) => a.id), ["open", "snooze"]);
  assert.equal(list.items[1].link, "");
  assert.equal(list.counts.now + list.counts.today, list.items.length);
});

test("GET /api/notify merges the cloud items and survives a failing source of them", async () => {
  const notify = createNotify({ queueFile: path.join(tmp, "q2.jsonl"), stateFile: path.join(tmp, "s2.json"), now: () => 10_000 });
  const get = (extra) => new Promise((ok) => notify.handle({ method: "GET" }, {}, new URL("http://x/api/notify"), { json: (_r, code, body) => ok({ code, body }), readBody() {}, extra }));
  const one = { source: "cloud", sourceId: "a", dedupeKey: "cloud:need:a", urgency: "now", title: "Agent: approve", body: "", link: "", actions: [{ id: "snooze", label: "Snooze" }], createdAt: new Date(5_000).toISOString() };
  assert.equal((await get(async () => [one])).body.items.length, 1);
  const failed = await get(async () => { throw new Error("vault gone"); });
  assert.equal(failed.code, 200);
  assert.equal(failed.body.items.length, 0);
});
