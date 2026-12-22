import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createInfraRoutes } from "./infraRoutes.mjs";

fs.mkdirSync("/tmp/agent-scratch", { recursive: true });
const scratch = fs.mkdtempSync(path.join("/tmp/agent-scratch", "infra-routes-"));
process.on("exit", () => fs.rmSync(scratch, { recursive: true, force: true }));

function rig(over = {}) {
  let t = 1_000_000;
  const calls = {};
  const mk = (name, fn) => async () => { calls[name] = (calls[name] ?? 0) + 1; return fn(calls[name]); };
  const sources = {
    launchd: mk("launchd", () => []), dashboards: mk("dashboards", () => []),
    lake: mk("lake", () => []), datasets: mk("datasets", () => []), cloud: mk("cloud", () => []),
    ...Object.fromEntries(Object.entries(over.sources ?? {}).map(([k, v]) => [k, mk(k, v)])),
  };
  const historyFile = path.join(scratch, `h-${Math.random().toString(36).slice(2)}.jsonl`);
  const configFile = path.join(scratch, `c-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(configFile, JSON.stringify({ receiptsDir: "/tmp/agent-scratch/none", ...over.config }));
  const snoozeFile = path.join(scratch, `z-${Math.random().toString(36).slice(2)}.json`);
  const routes = createInfraRoutes({ sources, now: () => t, historyFile, configFile, snoozeFile, runner: over.runner, mac: true, jobExtra: async (l) => (l === "com.josh.a" ? { plistPath: "/p/a.plist" } : null), receiptDays: over.receiptDays ?? (async () => [{ date: "2026-12-01" }]), dashboardWaitMs: 20 });
  const get = async (method = "GET") => {
    let out;
    const json = (res, code, body) => { out = { code, body }; };
    await routes.handle({ method }, {}, new URL("http://x/api/infra"), { json });
    return out;
  };
  const post = async (body, { method = "POST", local } = {}) => {
    let out;
    const json = (res, code, b) => { out = { code, body: b }; };
    const readBody = (req, res, cb) => cb(body);
    await routes.handle({ method }, {}, new URL("http://x/api/infra/action"), { json, readBody, local });
    await new Promise((r) => setTimeout(r, 5));
    return out;
  };
  return { get, post, calls, snoozeFile, historyFile, tick: (ms) => { t += ms; }, flush: () => new Promise((r) => setTimeout(r, 5)) };
}

const job = (over = {}) => ({ id: "j1", kind: "job", name: "J", source: "launchd", status: "ok", red: false, detail: "", lastRunAt: 100, cadence: null, link: null, runs: [], ...over });

test("cache hit within TTL calls the source once", async () => {
  const r = rig();
  await r.get(); r.tick(10_000); await r.get();
  assert.equal(r.calls.launchd, 1);
});

test("refreshes after TTL", async () => {
  const r = rig();
  await r.get(); r.tick(31_000); await r.get(); await r.flush();
  assert.equal(r.calls.launchd, 2);
  assert.equal(r.calls.dashboards, 1); // 10 minute TTL
});

test("stale-while-revalidate returns the old value without waiting", async () => {
  let release;
  const gate = new Promise((res) => { release = res; });
  const r = rig({ sources: { cloud: async (n) => (n === 1 ? [job({ id: "c", kind: "cloud", name: "old" })] : (await gate, [job({ id: "c", kind: "cloud", name: "new" })])) } });
  await r.get(); r.tick(31_000);
  const stale = await r.get();
  assert.equal(stale.body.cards[0].name, "old");
  release(); await r.flush();
  assert.equal((await r.get()).body.cards[0].name, "new");
});

test("failing source keeps last cards and reports ok:false", async () => {
  const r = rig({ sources: { datasets: async (n) => { if (n > 1) throw new Error("x".repeat(300)); return [job({ id: "d", kind: "dataset" })]; } } });
  await r.get(); r.tick(31_000); await r.get(); await r.flush();
  const { body } = await r.get();
  assert.equal(body.cards.length, 1);
  const s = body.sources.find((x) => x.source === "datasets");
  assert.equal(s.ok, false);
  assert.equal(s.note.length, 200);
});

test("history appends only on change and caps at 14", async () => {
  let n = 0;
  const r = rig({ sources: { launchd: async () => { n++; return [job({ lastRunAt: n <= 2 ? 100 : 100 + n, status: "ok" })]; } } });
  for (let i = 0; i < 30; i++) { await r.get(); r.tick(31_000); await r.flush(); }
  const lines = fs.readFileSync(r.historyFile, "utf8").trim().split("\n");
  assert.equal(JSON.parse(lines[0]).at, 100);
  assert.equal(lines.filter((l) => JSON.parse(l).at === 100).length, 1);
  const { body } = await r.get();
  assert.equal(body.cards[0].runs.length, 14);
  assert.ok(body.cards[0].runs[0].at > body.cards[0].runs[13].at);
});

test("history survives a new instance reading the file", async () => {
  const r = rig({ sources: { launchd: async () => [job()] } });
  await r.get();
  const again = createInfraRoutes({ sources: { launchd: async () => [job()], dashboards: async () => [], lake: async () => [], datasets: async () => [], cloud: async () => [] }, historyFile: r.historyFile, receiptDays: async () => [] });
  let out; await again.handle({ method: "GET" }, {}, new URL("http://x/api/infra"), { json: (_r, _c, b) => { out = b; } });
  assert.equal(fs.readFileSync(r.historyFile, "utf8").trim().split("\n").length, 1);
  assert.equal(out.cards[0].runs.length, 1);
});

test("history is compacted on load to the newest 50 runs per item", async () => {
  const r = rig({ sources: { launchd: async () => [job({ lastRunAt: 1000, status: "ok" })] } });
  const id = job().id;
  fs.writeFileSync(r.historyFile, Array.from({ length: 200 }, (_, i) => JSON.stringify({ id, at: i, status: "ok" })).join("\n") + "\n");
  await r.get();
  const lines = fs.readFileSync(r.historyFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.filter((l) => l.id === id).length, 51, "50 kept plus the new run");
  assert.equal(lines[0].at, 150);
});

test("POST gets 405", async () => {
  const r = rig();
  assert.equal((await r.get("POST")).code, 405);
});

test("workMemory falls back to [] when receiptDays throws", async () => {
  const r = rig({ receiptDays: async () => { throw new Error("no module"); } });
  const { body } = await r.get();
  assert.deepEqual(body.workMemory, []);
  assert.deepEqual(body.sources.find((s) => s.source === "workmemory"), { source: "workmemory", ok: false, note: "no module" });
});

const DASH = { scope: "acme", project: "web", events: [{ event: "a_snapshot", name: "A" }, { event: "b_snapshot", name: "B" }] };
const dashCard = (event, o) => job({ id: `dashboard:${event}`, kind: "dashboard", source: "vercel", ...o });

test("a slow first dashboards read returns one Loading card per event, then the real cards", async () => {
  let release;
  const gate = new Promise((res) => { release = res; });
  const r = rig({ config: { dashboards: DASH }, sources: { dashboards: async () => (await gate, [dashCard("a_snapshot", { status: "ok" }), dashCard("b_snapshot", { status: "ok" })]) } });
  const { body } = await r.get();
  assert.equal(body.sources.find((s) => s.source === "dashboards").note, "Loading from Vercel");
  assert.deepEqual(body.cards.map((c) => [c.id, c.status, c.detail]), [["dashboard:a_snapshot", "unknown", "Loading from Vercel"], ["dashboard:b_snapshot", "unknown", "Loading from Vercel"]]);
  release(); await r.flush();
  assert.deepEqual((await r.get()).body.cards.map((c) => c.status), ["ok", "ok"]);
});

test("a dashboards refresh that fails after a good read keeps the good cards", async () => {
  const r = rig({ config: { dashboards: DASH }, sources: { dashboards: async (n) => { if (n > 1) throw new Error("vercel down"); return [dashCard("a_snapshot", { status: "ok" })]; } } });
  await r.get(); r.tick(601_000); await r.get(); await r.flush();
  const { body } = await r.get();
  assert.deepEqual(body.cards.map((c) => [c.id, c.status]), [["dashboard:a_snapshot", "ok"]]);
  assert.deepEqual(body.sources.find((s) => s.source === "dashboards"), { source: "dashboards", ok: false, note: "vercel down" });
});

test("config file: read once per 30 s, missing file is no config", async () => {
  const configFile = path.join(scratch, "infra.json");
  const mkRoutes = () => createInfraRoutes({ cloudAgents: { list: async () => ({ runs: [], sources: [] }) }, configFile, receiptDays: async (dir) => [{ date: dir }], now: () => 1 });
  const ask = async (routes) => { let out; await routes.handle({ method: "GET" }, {}, new URL("http://x/api/infra"), { json: (_r, _c, b) => { out = b; } }); return out; };
  delete process.env.CANOPY_WORK_MEMORY_DIR;
  assert.deepEqual((await ask(mkRoutes())).workMemory, []);
  fs.writeFileSync(configFile, JSON.stringify({ receiptsDir: "/tmp/agent-scratch/rcpts" }));
  assert.deepEqual((await ask(mkRoutes())).workMemory, [{ date: "/tmp/agent-scratch/rcpts" }]);
});

test("workMemory falls back to the Settings vault's receipts when no override is set", async () => {
  delete process.env.CANOPY_WORK_MEMORY_DIR;
  const routes = createInfraRoutes({ cloudAgents: { list: async () => ({ runs: [], sources: [] }) }, configFile: path.join(scratch, "no-infra.json"), vaultPath: () => "/v", receiptDays: async (dir) => [{ date: dir }], now: () => 1 });
  let out;
  await routes.handle({ method: "GET" }, {}, new URL("http://x/api/infra"), { json: (_r, _c, b) => { out = b; } });
  assert.deepEqual(out.workMemory, [{ date: path.join("/v", "Operations", "Work Memory", "receipts") }]);
});

// Piece S: /api/infra/card and /api/infra/day.
function ask(routes, pathAndQuery, method = "GET") {
  let out;
  return routes.handle({ method }, {}, new URL(`http://x${pathAndQuery}`), { json: (_r, code, body) => { out = { code, body }; } }).then((h) => ({ h, ...out }));
}
const receiptsDir = fs.mkdtempSync(path.join(scratch, "rc-"));
const mkR = (over) => ({ id: "r", at: Date.parse("2026-12-01T10:00:00"), day: "2026-12-01", source: "claude", session: "s1", repo: "canopy", files: [], commits: [], tools: [], ...over });

test("card: job label validation, 404, other kinds null, 405", async () => {
  const routes = createInfraRoutes({ configFile: "/nope", jobExtra: async (l) => (l === "com.josh.ok" ? { id: `job:${l}`, schedule: "Every 15 min" } : null) });
  assert.equal((await ask(routes, "/api/infra/card?id=job:evil")).code, 400);
  assert.equal((await ask(routes, "/api/infra/card?id=job:com.josh.a/../b")).code, 400);
  assert.equal((await ask(routes, "/api/infra/card?id=job:com.josh.gone")).code, 404);
  assert.equal((await ask(routes, "/api/infra/card?id=job:com.josh.ok")).body.schedule, "Every 15 min");
  assert.deepEqual((await ask(routes, "/api/infra/card?id=lake:x")).body, { id: "lake:x", schedule: null, nextRunAt: null, plistPath: null, stdout: null, stderr: null });
  assert.equal((await ask(routes, "/api/infra/card?id=job:com.josh.ok", "POST")).code, 405);
});

test("day: groups by session, sorts, drops other days, no intent or outcome", async () => {
  let seen;
  const routes = createInfraRoutes({
    configFile: "/nope", receipts: async (dir, o) => { seen = { dir, o }; return [
      mkR({ session: "b", at: Date.parse("2026-12-01T11:00:00"), commits: ["abc1234"] }),
      mkR({ session: "a", at: Date.parse("2026-12-01T09:00:00"), repo: "" }),
      mkR({ session: "a", at: Date.parse("2026-12-01T09:30:00"), repo: "vault", commits: ["abc1234", "def5678"], intent: "SECRET", outcome: "SECRET" }),
      mkR({ session: "c", day: "2026-11-30" }),
    ]; },
  });
  process.env.CANOPY_WORK_MEMORY_DIR = receiptsDir;
  try {
    const { code, body } = await ask(routes, "/api/infra/day?date=2026-12-01");
    assert.equal(code, 200);
    assert.deepEqual(seen.o, { sinceDay: "2026-12-01" });
    assert.deepEqual(body.sessions.map((s) => s.session), ["a", "b"]);
    assert.deepEqual(body.sessions[0], { session: "a", source: "claude", repo: "vault", receipts: 2, firstAt: Date.parse("2026-12-01T09:00:00"), lastAt: Date.parse("2026-12-01T09:30:00"), commits: 2 });
    assert.ok(!JSON.stringify(body).includes("SECRET"));
    assert.equal((await ask(routes, "/api/infra/day?date=2026-13-01")).code, 400);
    assert.equal((await ask(routes, "/api/infra/day")).code, 400);
    assert.equal((await ask(routes, "/api/infra/day?date=2026-12-01", "POST")).code, 405);
    process.env.CANOPY_WORK_MEMORY_DIR = path.join(scratch, "missing");
    const gone = await ask(routes, "/api/infra/day?date=2026-12-01");
    assert.deepEqual([gone.code, gone.body.sessions], [200, []]);
    assert.ok(gone.body.note);
  } finally { delete process.env.CANOPY_WORK_MEMORY_DIR; }
});

const spy = () => { const f = async (cmd, args) => { f.calls.push([cmd, ...args]); return ""; }; f.calls = []; return f; };

test("POST /api/infra/action: 405 for other methods, 403 off the PC, 400 and 404 from validation", async () => {
  const r = rig({ runner: spy() });
  assert.equal((await r.post({}, { method: "PUT" })).code, 405);
  assert.equal((await r.post({ id: "job:com.josh.a", action: "run" }, { local: false })).code, 403);
  assert.equal((await r.post({ id: "job:com.josh.a", action: "zap" })).code, 400);
  assert.equal((await r.post({ id: "job:com.josh.zzz", action: "run" })).code, 404);
});

test("a run uses the server plist path and busts the launchd cache", async () => {
  const runner = spy();
  const r = rig({ runner, sources: { launchd: () => [] } });
  await r.get(); await r.get();
  assert.equal(r.calls.launchd, 1);
  const out = await r.post({ id: "job:com.josh.a", action: "pause", plistPath: "/etc/evil" });
  assert.equal(out.body.ok, true);
  assert.deepEqual(runner.calls[1], ["launchctl", "bootout", `gui/${process.getuid?.()}`, "/p/a.plist"]);
  await r.get();
  assert.equal(r.calls.launchd, 2);
});

test("snooze shows on the card and ends early on a new failure", async () => {
  const state = { lastRunAt: 100, status: "failed" };
  const r = rig({ runner: spy(), sources: { launchd: () => [job({ id: "job:com.josh.a", ...state })] } });
  await r.get();
  const set = await r.post({ id: "job:com.josh.a", action: "snooze", hours: 2 });
  assert.equal(set.body.snoozedUntil, 1_000_000 + 2 * 3_600_000);
  assert.equal((await r.get()).body.cards[0].snoozedUntil, set.body.snoozedUntil);
  state.lastRunAt = 200; r.tick(31_000); await r.get(); await r.flush();
  assert.equal((await r.get()).body.cards[0].snoozedUntil, null);
  state.lastRunAt = 100; state.status = "ok";
  const again = await r.post({ id: "job:com.josh.a", action: "snooze", hours: 1 });
  r.tick(3_600_001 + 31_000); await r.get(); await r.flush();
  assert.equal((await r.get()).body.cards[0].snoozedUntil, null, "expired: " + again.body.snoozedUntil);
});
