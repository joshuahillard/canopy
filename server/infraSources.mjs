import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { platform } from "./platform.mjs";
import { keychain as realKeychain } from "./connectors/keychain.mjs";

const DAY = 86_400_000;
const MAX_RUNS = 14;
const TABLE_NAME = /^[a-z_][a-z0-9_]*$/i;

// Read-only commands only. Output is returned as text; a failure throws its first stderr line.
const defaultRun = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  const [file, argv, o] = platform.runCommand(platform.cliDirs(cmd).find((f) => fs.existsSync(f)) ?? cmd, args);
  execFile(file, argv, { ...o, cwd: os.tmpdir(), timeout: opts.timeout ?? 20_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (err) reject(new Error(String(stderr || err.message).trim().split("\n")[0] || "failed"));
    else resolve(String(stdout));
  });
});

const defaultStat = (p) => { try { return fs.statSync(p); } catch { return null; } };

const ago = (ms) => {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${Math.max(m, 0)} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

const card = (o) => ({ fix: undefined, lastRunAt: null, cadence: null, link: null, runs: [], ...o, red: o.status === "failed" });

/** Rows of `launchctl list`: PID, last exit status, label. */
export function parseLaunchctl(text) {
  return String(text).split("\n").map((l) => l.trim().split(/\s+/)).filter((p) => p.length === 3 && p[2] !== "Label")
    .map(([pid, exit, label]) => ({ pid: pid === "-" ? null : Number(pid), exit: Number(exit) || 0, label }));
}

/** Expected gap between runs from a plist: { seconds, text }, or null when the job has no schedule. */
export function cadenceOf(plist) {
  if (plist.StartInterval) {
    const s = plist.StartInterval;
    return { seconds: s, text: `every ${s % 3600 === 0 ? `${s / 3600} h` : s % 60 === 0 ? `${s / 60} min` : `${s} s`}` };
  }
  const cal = plist.StartCalendarInterval;
  if (!cal) return null;
  const days = new Set([cal].flat().map((c) => c.Weekday).filter((d) => d !== undefined));
  if (days.size === 1) return { seconds: 7 * 86_400, text: "weekly" };
  if (days.size > 1) return { seconds: 3 * 86_400, text: "weekdays" };
  return { seconds: 86_400, text: "daily" };
}

export async function readLaunchd({
  run = defaultRun, agentsDir = path.join(os.homedir(), "Library", "LaunchAgents"), stat = defaultStat, now = Date.now, mac = platform.mac,
  readPlist = async (file) => JSON.parse(await run("plutil", ["-convert", "json", "-o", "-", file])),
} = {}) {
  if (!mac) return [card({ id: "job:gap", kind: "gap", name: "launchd", source: "launchd", status: "unknown", detail: "launchd needs macOS" })];
  const rows = parseLaunchctl(await run("launchctl", ["list"])).filter((r) => /^com\.josh(hillard)?\./.test(r.label));
  return Promise.all(rows.map(async (r) => {
    const plist = await readPlist(path.join(agentsDir, `${r.label}.plist`)).catch(() => ({}));
    const times = [plist.StandardOutPath, plist.StandardErrorPath].filter(Boolean).map((p) => stat(p)?.mtimeMs).filter(Number.isFinite);
    const lastRunAt = times.length ? Math.max(...times) : null;
    const cad = cadenceOf(plist);
    let status = "ok", detail = lastRunAt ? `Last log ${ago(now() - lastRunAt)}` : "";
    if (r.pid) { status = "running"; detail = `Running, pid ${r.pid}`; }
    else if (r.exit !== 0) { status = "failed"; detail = `Last exit ${r.exit}`; }
    else if (lastRunAt === null) { status = "unknown"; detail = "Never run"; }
    else if (cad && now() - lastRunAt > 2 * cad.seconds * 1000) { status = "late"; detail = `Late, last log ${ago(now() - lastRunAt)}`; }
    return card({ id: `job:${r.label}`, kind: "job", name: r.label.replace(/^com\.josh(hillard)?\./, ""), source: "launchd", status, detail, lastRunAt, cadence: cad?.text ?? null });
  }));
}

/** Runs from `vercel logs --json` lines: one per event with phase != "start", deduped by at+event, newest first. */
export function parseVercelLines(out, event) {
  const seen = new Map();
  for (const line of String(out).split("\n")) {
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    for (const m of [row?.message, ...(row?.logs ?? []).map((l) => l?.message)]) {
      let e;
      try { e = typeof m === "string" ? JSON.parse(m) : null; } catch { continue; }
      if (!e || e.event !== event || e.phase === "start") continue;
      const at = typeof e.at === "number" ? e.at : Date.parse(e.at) || row.timestamp;
      if (!Number.isFinite(at)) continue;
      const ok = e.outcomeCode === "OK" || e.outcomeCode === "UPDATED";
      seen.set(`${at}|${event}`, { at, status: ok ? "ok" : "failed", note: `${e.outcomeCode ?? "unknown"}${Number.isFinite(e.durationMs) ? `, ${e.durationMs} ms` : ""}` });
    }
  }
  return [...seen.values()].sort((a, b) => b.at - a.at).slice(0, MAX_RUNS);
}

/** config: { scope, project, link?, events: [{ event, name }] }; without it there is nothing to read. */
export async function readDashboards({ run = defaultRun, config } = {}) {
  if (!config?.events?.length) return [];
  return Promise.all(config.events.map(async ({ event, name }) => {
    const out = await run("vercel", ["logs", "--scope", config.scope, "--project", config.project, "--environment", "production", "--since", "24h", "--query", event, "--json", "--non-interactive"], { timeout: 60_000 });
    const runs = parseVercelLines(out, event);
    const status = !runs.length ? "late" : runs[0].status;
    return card({
      id: `dashboard:${event}`, kind: "dashboard", name, source: "vercel", status, runs, lastRunAt: runs[0]?.at ?? null,
      detail: runs.length ? `Newest run ${runs[0].note}` : "No run in the last 24 h", link: config.link ?? null,
    });
  }));
}

export async function readLake({ file, read = (f) => fs.promises.readFile(f, "utf8") } = {}) {
  if (!file) return [];
  const { sources = {} } = JSON.parse(await read(file));
  return Object.entries(sources).map(([key, s]) => {
    const state = String(s.state || "").toUpperCase();
    const status = state === "HEALTHY" ? "ok" : state === "PARTIAL" ? "late" : /STALE|FAIL|ERROR|MISSING|DOWN/.test(state) ? "failed" : "unknown";
    const at = Date.parse(s.last_evidence_at);
    return card({
      id: `lake:${key}`, kind: "lake", name: s.label || key, source: "data lake", status, detail: s.reason || state,
      lastRunAt: Number.isFinite(at) ? at : null, cadence: s.target ? `within ${s.target}` : null,
    });
  });
}

const defaultConnect = async (url) => {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000, query_timeout: 10_000, options: "-c default_transaction_read_only=on" });
  await client.connect();
  return { query: (sql) => client.query(sql), end: () => client.end() };
};

/** config: { label, keychainService, keychainAccount, table }; without it there is nothing to read. */
export async function readDatasets({ keychain = realKeychain, connect = defaultConnect, now = Date.now, config } = {}) {
  if (!config) return [];
  const { label, keychainService, keychainAccount, table } = config;
  if (!TABLE_NAME.test(String(table))) return [card({ id: "dataset:error", kind: "dataset", name: label, source: "postgres", status: "failed", detail: "Could not read datasets: table name in the infra config is not valid" })];
  const url = await keychain.get(keychainService, keychainAccount);
  if (!url) return [card({ id: "dataset:gap", kind: "dataset", name: label, source: "postgres", status: "not-connected", detail: "Not connected", fix: `security add-generic-password -U -s ${keychainService} -a ${keychainAccount} -w` })];
  let db;
  try {
    db = await connect(url);
    const { rows } = await db.query(`select dataset, as_of, rows from (select dataset, as_of, count(*)::int as rows, row_number() over (partition by dataset order by as_of desc) as rn from ${table} group by dataset, as_of) s where rn <= ${MAX_RUNS} order by dataset, as_of desc`);
    const byName = new Map();
    for (const r of rows) byName.set(r.dataset, [...(byName.get(r.dataset) ?? []), { at: new Date(r.as_of).getTime(), rows: r.rows }]);
    return [...byName].map(([name, snaps]) => {
      snaps.sort((a, b) => b.at - a.at);
      const gap = snaps.length > 1 ? Math.max((snaps[0].at - snaps.at(-1).at) / (snaps.length - 1), DAY) : DAY;
      const stale = now() - snaps[0].at > 2 * gap;
      return card({
        id: `dataset:${name}`, kind: "dataset", name, source: "postgres", status: stale ? "failed" : "ok", lastRunAt: snaps[0].at,
        detail: `${snaps[0].rows} rows, ${stale ? "stale, " : ""}as of ${ago(now() - snaps[0].at)}`, cadence: `about every ${Math.round(gap / DAY)} d`,
        runs: snaps.map((s) => ({ at: s.at, status: "ok", note: `${s.rows} rows` })),
      });
    });
  } catch (e) {
    // Connection errors can quote the URL, so any URL-shaped text is dropped before it leaves here.
    const msg = String(e.message || "failed").split(url).join("[url]").replace(/\w+:\/\/\S+/g, "[url]").slice(0, 160);
    return [card({ id: "dataset:error", kind: "dataset", name: label, source: "postgres", status: "failed", detail: `Could not read datasets: ${msg}` })];
  } finally {
    await db?.end().catch(() => {});
  }
}

const RUN_STATUS = { success: "ok", failed: "failed", running: "running", queued: "running" };

export async function readCloud({ cloudAgents }) {
  const { runs = [], sources = [] } = await cloudAgents.list();
  const label = (r) => `${sources.find((s) => s.source === r.source)?.label ?? r.source}${r.repo ? ` · ${r.repo.split("/").pop()}` : ""}`;
  // One card per source and repo: run names are commit subjects or task titles, so they rarely repeat.
  const groups = new Map();
  for (const r of [...runs].sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))) {
    const key = `${r.source}:${r.repo ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const cards = [...groups].map(([key, rs]) => {
    const list = rs.slice(0, MAX_RUNS).map((r) => ({ at: r.startedAt, status: RUN_STATUS[r.status] ?? "unknown", note: r.name }));
    const status = list[0].status;
    return card({
      id: `cloud:${key}`, kind: "cloud", name: label(rs[0]), source: rs[0].source, status, runs: list, lastRunAt: rs[0].startedAt, link: rs[0].url ?? null,
      detail: `${status === "failed" ? "Latest run failed" : status === "running" ? "Running" : status === "ok" ? "Latest run succeeded" : "Status unknown"}: ${rs[0].name}`,
    });
  });
  cards.push(card({ id: "gap:claude-routines", kind: "gap", name: "claude.ai routines", source: "claude.ai", status: "unknown", detail: "No local read path; routines that push no commits do not show here." }));
  return cards;
}
