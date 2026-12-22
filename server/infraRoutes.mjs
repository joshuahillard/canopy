// GET /api/infra: infrastructure cards from injectable sources, cached per source with stale-while-revalidate.
import fs from "node:fs";
import path from "node:path";
import { platform } from "./platform.mjs";
import { readJson, writeAtomic } from "./jsonFile.mjs";
import { createInfraActions, fakeRunner, JOB_LABEL } from "./infraActions.mjs";

const TTL = { dashboards: 600_000 };
const DEFAULT_TTL = 30_000;
const NAMES = ["launchd", "dashboards", "lake", "datasets", "cloud"];
const HISTORY_KINDS = new Set(["job", "lake"]);
const MAX_RUNS = 14;
const HISTORY_CAP = 50;

// Each reader gets the deps it names plus its piece of the runtime config; readCloud shares the server's cloud agents cache.
const PIECE = { launchd: (c) => ({ windowsTasks: c.windowsTasks }), dashboards: (c) => ({ config: c.dashboards }), datasets: (c) => ({ config: c.datasets }), lake: (c) => ({ file: c.lakeFile }) };
const CONFIG_TTL = 30_000;
const defaultSources = (deps, getConfig) => Object.fromEntries(NAMES.map((n) => [n, async () => {
  const mod = await import("./infraSources.mjs");
  return mod[`read${n[0].toUpperCase()}${n.slice(1)}`]({ ...deps, ...PIECE[n]?.(await getConfig()) });
}]));

const defaultReceiptDays = async (dir, opts) => (await import("./workGraphData.mjs")).readReceiptDays(dir, opts);

const defaultJobExtra = async (label, opts) => (await import("./infraSources.mjs")).readJobExtra(label, opts);
const defaultReceipts = async (dir, opts) => (await import("./workGraphData.mjs")).readReceipts(dir, opts);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function createInfraRoutes({ cloudAgents, sources = {}, now = Date.now, historyFile, configFile, receiptDays = defaultReceiptDays, receipts = defaultReceipts, jobExtra = defaultJobExtra, jobExtraOpts = {}, dashboardWaitMs = 5000, runner, vaultPath, snoozeFile = configFile ? path.join(path.dirname(configFile), "infra-snooze.json") : platform.dataPath("infra-snooze.json"), mac = platform.mac } = {}) {
  runner ??= process.env.CANOPY_INFRA_FAKE_RUNNER === "1" ? fakeRunner() : async (...a) => (await import("./infraSources.mjs")).defaultRun(...a);
  let config = null, configAt = 0;
  const getConfig = async () => {
    if (config && now() - configAt < CONFIG_TTL) return config;
    configAt = now();
    try { config = JSON.parse(await fs.promises.readFile(configFile, "utf8")) ?? {}; } catch { config = {}; }
    return config;
  };
  // An override wins; otherwise the receipts in the vault set in Settings, the same folder the Work graph reads.
  const receiptsDir = async () => {
    const vault = process.env.CANOPY_WORKGRAPH_VAULT || vaultPath?.();
    return process.env.CANOPY_WORK_MEMORY_DIR ?? (await getConfig()).receiptsDir ?? (vault ? path.join(vault, "Operations", "Work Memory", "receipts") : null);
  };

  const run = { ...defaultSources({ cloudAgents }, getConfig), ...sources };
  const pendingDashboards = async () => (await import("./infraSources.mjs")).pendingDashboards((await getConfig()).dashboards);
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
    // Compact: keep the newest HISTORY_CAP runs per item, in memory and on disk.
    let trimmed = false;
    for (const list of history.values()) if (list.length > HISTORY_CAP) { list.splice(0, list.length - HISTORY_CAP); trimmed = true; }
    if (trimmed) {
      const out = [...history].flatMap(([id, list]) => list.map((r) => JSON.stringify({ id, at: r.at, status: r.status })));
      try { writeAtomic(historyFile, out.join("\n") + "\n"); } catch { /* the next start retries */ }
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
      if (list.length > HISTORY_CAP) list.shift();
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
        const value = await fn();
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

  async function read(name, fn, { onFail, firstWaitMs, pending } = {}) {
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
      if (timedOut) return { value: await pending(), ok: true, note: "Loading from Vercel" };
    }
    return state.get(name);
  }

  const withRuns = (cards) => cards.map((c) => HISTORY_KINDS.has(c.kind) && history?.has(c.id) ? { ...c, runs: history.get(c.id).slice(-MAX_RUNS).reverse() } : c);

  async function card(res, id, json) {
    const nothing = { id, schedule: null, nextRunAt: null, plistPath: null, stdout: null, stderr: null };
    if (!id.startsWith("job:")) return json(res, 200, nothing);
    const label = id.slice(4);
    if (!JOB_LABEL.test(label)) return json(res, 400, { error: "bad job label" });
    const extra = await jobExtra(label, { now, ...jobExtraOpts });
    return extra ? json(res, 200, extra) : json(res, 404, { error: "no plist for that job" });
  }

  async function day(res, date, json) {
    if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T12:00:00`))) return json(res, 400, { error: "date must be YYYY-MM-DD" });
    const dir = await receiptsDir();
    if (!dir || !fs.existsSync(dir)) return json(res, 200, { date, sessions: [], note: "No Work Memory folder to read" });
    const groups = new Map();
    for (const r of await receipts(dir, { sinceDay: date })) {
      if (r.day !== date) continue;
      const g = groups.get(r.session) ?? groups.set(r.session, { session: r.session, source: r.source, repo: null, receipts: 0, shas: new Set(), firstAt: r.at, lastAt: r.at }).get(r.session);
      g.receipts++; g.repo ??= r.repo || null;
      for (const sha of r.commits) g.shas.add(sha);
      g.firstAt = Math.min(g.firstAt, r.at); g.lastAt = Math.max(g.lastAt, r.at);
    }
    const sessions = [...groups.values()].map(({ shas, ...g }) => ({ ...g, commits: shas.size })).sort((a, b) => a.firstAt - b.firstAt);
    return json(res, 200, { date, sessions });
  }

  const lastRunOf = (id) => [...state.values()].flatMap((s) => (Array.isArray(s.value) ? s.value : [])).find((c) => c.id === id)?.lastRunAt;
  const actions = createInfraActions({
    runner, snoozeFile, getConfig, lastRunOf, now, mac: mac || process.env.CANOPY_INFRA_FAKE_RUNNER === "1",
    jobExtra: (label) => jobExtra(label, { now, ...jobExtraOpts }),
  });

  // A snooze holds until it expires or the card fails again after the run it was set on.
  const withSnooze = (cards) => {
    const all = readJson(snoozeFile, {});
    return cards.map((c) => {
      const s = all[c.id];
      const live = s && s.until > now() && !(c.status === "failed" && (c.lastRunAt ?? 0) > (s.atRunAt ?? 0));
      return { ...c, snoozedUntil: live ? s.until : null };
    });
  };

  async function handle(req, res, url, { json, readBody, local }) {
    if (url.pathname === "/api/infra/action") {
      if (req.method !== "POST") return json(res, 405, { error: "POST only" }), true;
      if (local === false) return json(res, 403, { error: "Run actions on the PC that runs Canopy." }), true;
      readBody(req, res, async (body) => {
        const r = await actions(body ?? {});
        if (r.bust) { state.delete("launchd"); state.delete("lake"); }
        json(res, r.code, r.body);
      });
      return true;
    }
    const sub = { "/api/infra/card": () => card(res, url.searchParams.get("id") ?? "", json), "/api/infra/day": () => day(res, url.searchParams.get("date") ?? "", json) }[url.pathname];
    if (sub) return req.method !== "GET" ? (json(res, 405, { error: "GET only" }), true) : (await sub(), true);
    if (url.pathname !== "/api/infra") return false;
    if (req.method !== "GET") return json(res, 405, { error: "GET only" }), true;
    const [results, wm] = await Promise.all([
      Promise.all(NAMES.map((n) => read(n, run[n], n === "dashboards" ? { firstWaitMs: dashboardWaitMs, pending: pendingDashboards } : {}))),
      read("workmemory", async () => {
        const dir = await receiptsDir();
        return dir ? receiptDays(dir, { days: 30 }) : [];
      }, { onFail: () => [] }),
    ]);
    await loadHistory();
    const cards = results.flatMap((r) => r.value ?? []);
    const report = NAMES.map((n, i) => ({ source: n, ok: results[i].ok, note: results[i].note ?? "" }));
    if (!wm.ok) report.push({ source: "workmemory", ok: false, note: wm.note });
    json(res, 200, { generatedAt: now(), cards: withRuns(withSnooze(cards)), sources: report, workMemory: wm.value ?? [] });
    return true;
  }

  return { handle };
}
