import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createInfraRoutes } from "./infraRoutes.mjs";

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
  fs.writeFileSync(configFile, JSON.stringify({ receiptsDir: "/tmp/agent-scratch/none" }));
  const routes = createInfraRoutes({ sources, now: () => t, historyFile, configFile, receiptDays: over.receiptDays ?? (async () => [{ date: "2026-12-01" }]), dashboardWaitMs: 20 });
  const get = async (method = "GET") => {
    let out;
    const json = (res, code, body) => { out = { code, body }; };
    await routes.handle({ method }, {}, new URL("http://x/api/infra"), { json });
    return out;
  };
  return { get, calls, historyFile, tick: (ms) => { t += ms; }, flush: () => new Promise((r) => setTimeout(r, 5)) };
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

test("first dashboards request waits at most the cap then returns Loading", async () => {
  const r = rig({ sources: { dashboards: () => new Promise(() => {}) } });
  const { body } = await r.get();
  assert.equal(body.sources.find((s) => s.source === "dashboards").note, "Loading from Vercel");
  assert.equal(body.cards.length, 0);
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
