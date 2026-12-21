import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { platform } from "./platform.mjs";
import { keychain as realKeychain } from "./connectors/keychain.mjs";

const DAY = 86_400_000;
const MAX_RUNS = 14;
const TABLE_NAME = /^[a-z_][a-z0-9_]*$/i;

// argv only, no shell, with a timeout. Output is returned as text; a failure throws its first stderr line.
export const defaultRun = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  const [file, argv, o] = platform.runCommand(platform.cliDirs(cmd).find((f) => fs.existsSync(f)) ?? cmd, args);
  execFile(file, argv, { ...o, cwd: opts.cwd ?? os.tmpdir(), timeout: opts.timeout ?? 20_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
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

const hourly = (c) => c.Hour === undefined && c.Weekday === undefined && c.Day === undefined;

/** Expected gap between runs from a plist: { seconds, text }, or null when the job has no schedule. */
export function cadenceOf(plist) {
  if (plist.StartInterval) {
    const s = plist.StartInterval;
    return { seconds: s, text: `every ${s % 3600 === 0 ? `${s / 3600} h` : s % 60 === 0 ? `${s / 60} min` : `${s} s`}` };
  }
  const cal = plist.StartCalendarInterval;
  if (!cal) return null;
  // A Minute with no Hour, day or weekday fires every hour, the same rule cadenceSec uses.
  if ([cal].flat().some((c) => hourly(c) && c.Minute !== undefined)) return { seconds: 3600, text: "hourly" };
  const days = new Set([cal].flat().map((c) => c.Weekday).filter((d) => d !== undefined));
  if (days.size === 1) return { seconds: 7 * 86_400, text: "weekly" };
  if (days.size > 1) return { seconds: 3 * 86_400, text: "weekdays" };
  return { seconds: 86_400, text: "daily" };
}

/** Seconds between runs for the cards: an interval, hourly, daily or weekly calendar entry, else null. */
export function cadenceSec(plist) {
  if (plist.StartInterval) return plist.StartInterval;
  const entries = [plist.StartCalendarInterval].flat().filter(Boolean);
  if (!entries.length) return null;
  if (entries.some(hourly)) return 3600;
  const days = new Set(entries.map((c) => c.Weekday).filter((d) => d !== undefined));
  return days.size === 0 ? 86_400 : days.size === 1 ? 604_800 : null;
}

const defaultAgentsDir = path.join(os.homedir(), "Library", "LaunchAgents");
const defaultReadPlist = async (file) => JSON.parse(await defaultRun("plutil", ["-convert", "json", "-o", "-", file]));
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Schedule text from a plist: "Every 15 min", "Weekdays at 8:30", or null when there is none. */
export function describeSchedule(plist) {
  if (plist.StartInterval) return cadenceOf(plist).text.replace(/^./, (c) => c.toUpperCase());
  const entries = [plist.StartCalendarInterval].flat().filter(Boolean);
  if (!entries.length) return null;
  const days = [...new Set(entries.map((c) => c.Weekday).filter((d) => d !== undefined).map((d) => d % 7))].sort();
  const day = !days.length ? "Daily" : days.join() === "1,2,3,4,5" ? "Weekdays" : days.map((d) => DAY_NAMES[d]).join(", ");
  const times = entries.map((c) => (c.Hour === undefined ? `hourly at :${String(c.Minute ?? 0).padStart(2, "0")}` : `${c.Hour}:${String(c.Minute ?? 0).padStart(2, "0")}`));
  return `${day} at ${[...new Set(times)].join(", ")}`;
}

/** Next run in epoch ms: interval gives last + interval (never before now), calendar gives the earliest match in 8 days (missing keys match anything). */
export function nextRun(plist, lastRunAt, now) {
  if (plist.StartInterval) return Math.round(Math.max((lastRunAt ?? now) + plist.StartInterval * 1000, now));
  const entries = [plist.StartCalendarInterval].flat().filter(Boolean);
  if (!entries.length) return null;
  const at = new Date(Math.floor(now / 60_000) * 60_000 + 60_000);
  for (let i = 0; i < 8 * 1440; i++, at.setMinutes(at.getMinutes() + 1)) {
    const hit = entries.some((c) => (c.Month ?? at.getMonth() + 1) === at.getMonth() + 1 && (c.Day ?? at.getDate()) === at.getDate()
      && (c.Weekday === undefined || c.Weekday % 7 === at.getDay()) && (c.Hour ?? at.getHours()) === at.getHours() && (c.Minute ?? at.getMinutes()) === at.getMinutes());
    if (hit) return at.getTime();
  }
  return null;
}

/** Last 60 lines of the last 64 KB of a log. Paths outside the home folder are not read. */
export function readLogTail(file, home = os.homedir()) {
  const out = { path: file, exists: false, lines: [] };
  try {
    const real = fs.realpathSync(file), root = fs.realpathSync(home);
    if (!real.startsWith(root + path.sep)) return out;
    const size = fs.statSync(real).size, start = Math.max(0, size - 65_536), buf = Buffer.alloc(size - start);
    const fd = fs.openSync(real, "r");
    try { fs.readSync(fd, buf, 0, buf.length, start); } finally { fs.closeSync(fd); }
    const lines = buf.toString("utf8").split("\n");
    if (start > 0) lines.shift();
    if (lines.at(-1) === "") lines.pop();
    return { path: file, exists: true, lines: lines.slice(-60) };
  } catch { return out; }
}

/** CardExtra for a job label, or null when its plist is missing. */
export async function readJobExtra(label, { agentsDir = defaultAgentsDir, readPlist = defaultReadPlist, stat = defaultStat, now = Date.now, home } = {}) {
  const plistPath = path.join(agentsDir, `${label}.plist`);
  let plist;
  try { plist = await readPlist(plistPath); } catch { return null; }
  const times = [plist.StandardOutPath, plist.StandardErrorPath].filter(Boolean).map((p) => stat(p)?.mtimeMs).filter(Number.isFinite);
  const tail = (p) => (p ? readLogTail(p, home) : null);
  return {
    id: `job:${label}`, schedule: describeSchedule(plist), nextRunAt: nextRun(plist, times.length ? Math.max(...times) : null, now()),
    plistPath, stdout: tail(plist.StandardOutPath), stderr: tail(plist.StandardErrorPath),
  };
}

/** Rows of `schtasks /query /fo csv /v`, one per task (its first trigger row), TaskName without the leading backslash.
 * Fields split on "," because schtasks does not escape the quotes inside Task To Run; the header repeats per folder. */
export function parseSchtasksCsv(text) {
  let head = null;
  const out = new Map();
  for (const raw of String(text).split("\n")) {
    const l = raw.trim();
    if (l.length < 2 || l[0] !== '"' || l.at(-1) !== '"') continue;
    const f = l.slice(1, -1).split('","');
    if (f[1] === "TaskName") { head ??= f; continue; }
    if (!head) continue;
    const row = Object.fromEntries(head.map((k, i) => [k, f[i] ?? ""]));
    row.TaskName = row.TaskName.replace(/^\\/, "");
    if (!out.has(row.TaskName)) out.set(row.TaskName, row);
  }
  return [...out.values()];
}

const NEVER_RAN = "267011"; // SCHED_S_TASK_HAS_NOT_RUN

/** Windows scheduled tasks whose name starts with one of `prefixes`; none configured reads nothing. */
export async function readSchtasks({ run = defaultRun, now = Date.now, prefixes = [] } = {}) {
  if (!prefixes.length) return [];
  const rows = parseSchtasksCsv(await run("schtasks", ["/query", "/fo", "csv", "/v"])).filter((r) => prefixes.some((p) => r.TaskName.startsWith(p)));
  return rows.map((r) => {
    const t = Date.parse(r["Last Run Time"]);
    const lastRunAt = Number.isFinite(t) && new Date(t).getFullYear() > 2000 ? t : null; // 11/30/1999 means never
    const rep = /^(\d+) Hour\(s\), (\d+) Minute\(s\)/.exec(r["Repeat: Every"] ?? "");
    const repSec = rep ? Number(rep[1]) * 3600 + Number(rep[2]) * 60 : 0;
    const type = (r["Schedule Type"] ?? "").trim();
    const cadence = repSec ? `every ${repSec % 3600 ? `${repSec / 60} min` : `${repSec / 3600} h`}` : type || null;
    const result = r["Last Result"];
    let status = "ok", detail = lastRunAt ? `Last run ${ago(now() - lastRunAt)}` : "";
    if (r.Status === "Running") { status = "running"; detail = "Running"; }
    else if (r.Status === "Disabled") { status = "unknown"; detail = "Disabled"; }
    else if (result === NEVER_RAN || lastRunAt === null) { status = "unknown"; detail = "Never run"; }
    else if (result !== "0") { status = "failed"; detail = `Last result 0x${(Number(result) >>> 0).toString(16).toUpperCase()}`; }
    return card({
      id: `task:${r.TaskName}`, kind: "job", name: r.TaskName, source: "Task Scheduler", status, detail, lastRunAt, cadence,
      cadenceSec: repSec || (type === "Daily" ? 86_400 : type === "Weekly" ? 604_800 : null), paused: r.Status === "Disabled",
    });
  });
}

export async function readLaunchd({
  run = defaultRun, agentsDir = defaultAgentsDir, stat = defaultStat, now = Date.now, mac = platform.mac, windowsTasks,
  readPlist = async (file) => JSON.parse(await run("plutil", ["-convert", "json", "-o", "-", file])),
  list = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } },
} = {}) {
  if (!mac) return readSchtasks({ run, now, prefixes: windowsTasks?.prefixes ?? [] });
  const rows = parseLaunchctl(await run("launchctl", ["list"])).filter((r) => /^com\.josh(hillard)?\./.test(r.label));
  // A plist whose label launchctl no longer lists is a paused job.
  const loaded = new Set(rows.map((r) => r.label));
  const paused = list(agentsDir).filter((f) => f.endsWith(".plist") && /^com\.josh(hillard)?\./.test(f) && !loaded.has(f.slice(0, -6)))
    .map((f) => ({ pid: null, exit: 0, label: f.slice(0, -6), paused: true }));
  return Promise.all([...rows, ...paused].map(async (r) => {
    const plist = await readPlist(path.join(agentsDir, `${r.label}.plist`)).catch(() => ({}));
    const times = [plist.StandardOutPath, plist.StandardErrorPath].filter(Boolean).map((p) => stat(p)?.mtimeMs).filter(Number.isFinite);
    const lastRunAt = times.length ? Math.max(...times) : null;
    const cad = cadenceOf(plist);
    let status = "ok", detail = lastRunAt ? `Last log ${ago(now() - lastRunAt)}` : "";
    if (r.paused) { status = "unknown"; detail = "Paused"; }
    else if (r.pid) { status = "running"; detail = `Running, pid ${r.pid}`; }
    else if (r.exit !== 0) { status = "failed"; detail = `Last exit ${r.exit}`; }
    else if (lastRunAt === null) { status = "unknown"; detail = "Never run"; }
    else if (cad && now() - lastRunAt > 2 * cad.seconds * 1000) { status = "late"; detail = `Late, last log ${ago(now() - lastRunAt)}`; }
    return card({ id: `job:${r.label}`, kind: "job", name: r.label.replace(/^com\.josh(hillard)?\./, ""), source: "launchd", status, detail, lastRunAt, cadence: cad?.text ?? null, cadenceSec: cadenceSec(plist), paused: !!r.paused });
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

const dashCard = (config, { event, name }, o) => card({ id: `dashboard:${event}`, kind: "dashboard", name, source: "vercel", link: config.link ?? null, ...o });

/** One unknown card per configured event, shown while the first Vercel read is still running. */
export const pendingDashboards = (config) => (config?.events ?? []).map((e) => dashCard(config, e, { status: "unknown", detail: "Loading from Vercel" }));

/** config: { scope, project, link?, events: [{ event, name }] }; without it there is nothing to read. A failed event gives its own unknown card. */
export async function readDashboards({ run = defaultRun, config } = {}) {
  if (!config?.events?.length) return [];
  return Promise.all(config.events.map(async (e) => {
    let out;
    try {
      out = await run("vercel", ["logs", "--scope", config.scope, "--project", config.project, "--environment", "production", "--since", "24h", "--limit", "20", "--query", e.event, "--json", "--non-interactive"], { timeout: 60_000 });
    } catch (err) {
      return dashCard(config, e, { status: "unknown", detail: `Vercel read failed: ${err?.message ?? err}` });
    }
    const runs = parseVercelLines(out, e.event);
    return dashCard(config, e, {
      status: runs.length ? runs[0].status : "late", runs, lastRunAt: runs[0]?.at ?? null,
      detail: runs.length ? `Newest run ${runs[0].note}` : "No run in the last 24 h",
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
  // A source that could not be read keeps a card, so a sign-in or network failure does not just hide its runs.
  for (const s of sources) if (s.reachable === false) cards.push(card({ id: `cloud:${s.source}:error`, kind: "cloud", name: s.label ?? s.source, source: s.source, status: s.unsupported ? "unknown" : "failed", detail: s.unsupported ? `Cloud task status unavailable: ${s.note}` : `Could not read ${s.label ?? s.source}: ${s.note}` }));
  cards.push(card({ id: "gap:claude-routines", kind: "gap", name: "claude.ai routines", source: "claude.ai", status: "unknown", detail: "No local read path; routines that push no commits do not show here." }));
  return cards;
}
