// GET /api/infra: infrastructure cards from injectable sources, cached per source with stale-while-revalidate.
import fs from "node:fs";
import path from "node:path";

const TTL = { dashboards: 600_000 };
const DEFAULT_TTL = 30_000;
const NAMES = ["launchd", "dashboards", "lake", "datasets", "cloud"];
const HISTORY_KINDS = new Set(["job", "lake"]);
const MAX_RUNS = 14;

// Each reader gets the deps it names plus its piece of the runtime config; readCloud shares the server's cloud agents cache.
const PIECE = { dashboards: (c) => ({ config: c.dashboards }), datasets: (c) => ({ config: c.datasets }), lake: (c) => ({ file: c.lakeFile }) };
const CONFIG_TTL = 30_000;
const defaultSources = (deps, getConfig) => Object.fromEntries(NAMES.map((n) => [n, async () => {
  const mod = await import("./infraSources.mjs");
  return mod[`read${n[0].toUpperCase()}${n.slice(1)}`]({ ...deps, ...PIECE[n]?.(await getConfig()) });
}]));

const defaultReceiptDays = async (dir, opts) => (await import("./workGraphData.mjs")).readReceiptDays(dir, opts);

export function createInfraRoutes({ cloudAgents, sources = {}, now = Date.now, historyFile, configFile, receiptDays = defaultReceiptDays, dashboardWaitMs = 5000 } = {}) {
  let config = null, configAt = 0;
  const getConfig = async () => {
    if (config && now() - configAt < CONFIG_TTL) return config;
    configAt = now();
    try { config = JSON.parse(await fs.promises.readFile(configFile, "utf8")) ?? {}; } catch { config = {}; }
    return config;
  };
  const run = { ...defaultSources({ cloudAgents }, getConfig), ...sources };
  const state = new Map();
  let history = null; // Map id -> [{at,status}] oldest first, loaded on first need
  let historyLoad = null;
  let writing = Promise.resolve();

  const loadHistory = () => historyLoad ??= (async () => {
    history = new Map();
    if (!historyFile) return;
    let text = "";
    try { text = await fs.promises.readFile(historyFile, "utf8"); } catch { return; }
    for (const line of text.split("\n")) {
      try {
        const e = JSON.parse(line);
        if (e?.id) (history.get(e.id) ?? history.set(e.id, []).get(e.id)).push({ at: e.at, status: e.status });
      } catch { /* skip a torn line */ }
    }
  })();

  async function noteHistory(cards) {
    await loadHistory();
    const lines = [];
    for (const c of cards) {
      if (!HISTORY_KINDS.has(c.kind) || c.lastRunAt == null) continue;
      const list = history.get(c.id) ?? history.set(c.id, []).get(c.id);
      const last = list.at(-1);
      if (last && last.at === c.lastRunAt && last.status === c.status) continue;
      list.push({ at: c.lastRunAt, status: c.status });
      lines.push(JSON.stringify({ id: c.id, at: c.lastRunAt, status: c.status }));
    }
    if (lines.length && historyFile) {
      writing = writing.then(async () => {
        await fs.promises.mkdir(path.dirname(historyFile), { recursive: true });
        await fs.promises.appendFile(historyFile, lines.join("\n") + "\n");
      }).catch(() => {});
      await writing;
    }
  }

  function refresh(name, fn, onFail) {
    const s = state.get(name) ?? {};
    state.set(name, s);
    if (s.inflight) return s.inflight;
    s.inflight = (async () => {
      try {
        let value = await fn();
        if (NAMES.includes(name)) await noteHistory(value);
        s.value = value; s.ok = true; s.note = "";
      } catch (err) {
        s.ok = false; s.note = String(err?.message ?? err).slice(0, 200);
        if (onFail) s.value = onFail();
      }
      s.at = now(); s.loaded = true; s.inflight = null;
    })();
    return s.inflight;
  }

  async function read(name, fn, { onFail, firstWaitMs } = {}) {
    const s = state.get(name);
    if (s?.loaded) {
      if (now() - s.at >= (TTL[name] ?? DEFAULT_TTL)) refresh(name, fn, onFail);
      return s;
    }
    const p = refresh(name, fn, onFail);
    if (firstWaitMs == null) await p;
    else {
      let timer;
      const timedOut = await Promise.race([p.then(() => false), new Promise((r) => { timer = setTimeout(() => r(true), firstWaitMs); })]);
      clearTimeout(timer);
      if (timedOut) return { value: [], ok: true, note: "Loading from Vercel" };
    }
    return state.get(name);
  }

  const withRuns = (cards) => cards.map((c) => HISTORY_KINDS.has(c.kind) && history?.has(c.id) ? { ...c, runs: history.get(c.id).slice(-MAX_RUNS).reverse() } : c);

  async function handle(req, res, url, { json }) {
    if (url.pathname !== "/api/infra") return false;
    if (req.method !== "GET") return json(res, 405, { error: "GET only" }), true;
    const [results, wm] = await Promise.all([
      Promise.all(NAMES.map((n) => read(n, run[n], n === "dashboards" ? { firstWaitMs: dashboardWaitMs } : {}))),
      read("workmemory", async () => {
        const dir = process.env.CANOPY_WORK_MEMORY_DIR ?? (await getConfig()).receiptsDir;
        return dir ? receiptDays(dir, { days: 30 }) : [];
      }, { onFail: () => [] }),
    ]);
    await loadHistory();
    const cards = results.flatMap((r) => r.value ?? []);
    const report = NAMES.map((n, i) => ({ source: n, ok: results[i].ok, note: results[i].note ?? "" }));
    if (!wm.ok) report.push({ source: "workmemory", ok: false, note: wm.note });
    json(res, 200, { generatedAt: now(), cards: withRuns(cards), sources: report, workMemory: wm.value ?? [] });
    return true;
  }

  return { handle };
}
