import { claudeProjects, codexSessions } from "./homes.mjs";
import fs from "node:fs";
import { platform, envVar } from "./platform.mjs";
import os from "node:os";
import path from "node:path";
import { contentProject, warmRoots } from "./contentProject.mjs";
import { claudeLine, codexLine, dayKey, noteStart, newFileState, num, sessionOf } from "./usageParse.mjs";
import { CACHE_VERSION, loadCache, writeCache } from "./usageCache.mjs";

export { CACHE_VERSION, dayKey, num };
const DAY_MS = 86_400_000;
const RESCAN_MS = 60_000;
const FIRST_SCAN_WRITE_MS = 30_000;
const NL = 0x0a;


function resolveOpts(opts = {}) {
  const home = os.homedir();
  return {
    claudeRoot: opts.claudeRoot ?? claudeProjects(),
    codexRoot: opts.codexRoot ?? codexSessions(),
    cachePath: opts.cachePath ?? envVar("USAGE_CACHE")
      ?? platform.dataPath("usage-cache.json"),
  };
}

// Hidden folders are skipped: Syncthing keeps old copies of transcripts in .stversions.
async function listJsonl(root) {
  const out = [];
  const walk = async (dir) => {
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.isFile() && e.name.endsWith(".jsonl")) out.push(p);
    }
  };
  await walk(root);
  return out;
}

// Reads complete lines from `start`, returns the byte offset after the last newline.
async function readLines(file, start, onLine) {
  let offset = start;
  let carry = null;
  const stream = fs.createReadStream(file, { start, highWaterMark: 1 << 20 });
  for await (const chunk of stream) {
    let buf = carry ? Buffer.concat([carry, chunk]) : chunk;
    let from = 0;
    let nl;
    while ((nl = buf.indexOf(NL, from)) !== -1) {
      if (nl > from) onLine(buf.subarray(from, nl));
      from = nl + 1;
    }
    offset += from;
    carry = from < buf.length ? Buffer.from(buf.subarray(from)) : null;
    await new Promise(setImmediate);
  }
  return offset;
}

// First 256 bytes, so a file replaced by a longer one is not mistaken for an append.
async function headOf(file) {
  try {
    const fh = await fs.promises.open(file, "r");
    try {
      const { buffer, bytesRead } = await fh.read(Buffer.alloc(256), 0, 256, 0);
      return buffer.subarray(0, bytesRead).toString("base64");
    } finally { await fh.close(); }
  } catch { return null; }
}

let state = null;
let version = 0;

function stateFor(opts) {
  const o = resolveOpts(opts);
  const key = `${o.claudeRoot}|${o.codexRoot}|${o.cachePath}`;
  if (state?.key !== key) {
    state = { key, opts: o, files: loadCache(o.cachePath), scan: null, firstDone: false, lastScan: 0, lastWrite: 0, sources: [] };
  }
  return state;
}

async function runScan(st) {
  const { claudeRoot, codexRoot, cachePath } = st.opts;
  const first = !st.firstDone;
  const [claude, codex] = await Promise.all([listJsonl(claudeRoot), listJsonl(codexRoot)]);
  const found = [...claude.map((p) => [p, "claude"]), ...codex.map((p) => [p, "codex"])];
  const live = new Set(found.map(([p]) => p));
  // Claude Code deletes old transcripts; keep their rollups so All time keeps its history.
  for (const [p, f] of st.files) if (!live.has(p)) f.gone = true;
  // No age cutoff: All time on the dashboard reads every day the rollups hold.
  for (const [p, f] of st.files) {
    if (f.gone && !Object.keys(f.days).length) { st.files.delete(p); st.dirty = true; }
  }
  const counts = { claude: { files: claude.length, scanned: 0 }, codex: { files: codex.length, scanned: 0 } };
  st.sources = [{ engine: "claude", ...counts.claude }, { engine: "codex", ...counts.codex }];
  const tally = () => { st.sources = Object.entries(counts).map(([engine, c]) => ({ engine, ...c })); };
  for (const [file, engine] of found) {
    let stat;
    try { stat = await fs.promises.stat(file); } catch { continue; }
    let fs_ = st.files.get(file);
    if (fs_?.gone) delete fs_.gone;
    const unchanged = fs_ && fs_.size === stat.size && fs_.mtimeMs === stat.mtimeMs;
    if (!unchanged) {
      // Appended files resume from their offset; shrunk or rewritten files are read again.
      const head = await headOf(file);
      const resume = fs_ && fs_.engine === engine && stat.size > fs_.size && fs_.offset <= stat.size && fs_.head === head;
      const work = resume ? structuredClone(fs_) : newFileState(engine, sessionOf(file, engine));
      const handler = engine === "claude" ? claudeLine : codexLine;
      try {
        work.offset = await readLines(file, work.offset, (buf) => { noteStart(work, buf); handler(work, buf); });
        work.size = stat.size;
        work.head = head;
        work.mtimeMs = stat.mtimeMs;
        st.files.set(file, work);
        st.dirty = true;
      } catch {
        continue;
      }
    }
    counts[engine].scanned++;
    tally();
    if (first && Date.now() - st.lastWrite >= FIRST_SCAN_WRITE_MS) {
      if (await writeCache(cachePath, st.files)) st.lastWrite = Date.now();
    }
  }
  // A scan that read nothing new leaves the cache file as it is. A failed write stays dirty for the next scan.
  if (st.dirty && await writeCache(cachePath, st.files)) { st.dirty = false; st.lastWrite = Date.now(); }
  else if (!st.dirty) st.lastWrite = Date.now();
  // Later sync repoRoot calls (sessionIndex) then hit the cache instead of walking the disk.
  const dirs = new Set();
  for (const f of st.files.values()) { if (f.meta?.cwd) dirs.add(f.meta.cwd); for (const d of Object.keys(f.touch ?? {})) dirs.add(d); }
  await warmRoots(dirs);
  st.firstDone = true;
}

function startScan(st) {
  st.lastScan = Date.now();
  st.scan = runScan(st).finally(() => { st.scan = null; version++; });
  return st.scan;
}

const segments = (f) => String(f).replaceAll("\\", "/").toLowerCase().split("/").filter(Boolean);

function respond(st, now, hiddenFolders = [], historySince = null) {
  // Entries match whole path segments, so "C:/proj/a" never hides "C:/proj/canopy".
  const hidden = hiddenFolders.map(segments).filter((h) => h.length > 0);
  const shown = (folder) => {
    const f = segments(folder);
    return !hidden.some((h) => f.some((_, i) => h.every((seg, j) => f[i + j] === seg)));
  };
  const days = new Map();
  // A chat that started before historySince stays in the totals but is flagged old, so chat lists skip it.
  const since = Date.parse(historySince ?? "");
  const started = new Map();
  if (Number.isFinite(since)) {
    for (const f of st.files.values()) {
      for (const [key, d] of Object.entries(f.days)) {
        const [y, mo, da] = key.split("-").map(Number);
        for (const [id, v] of Object.entries(d.bySession ?? {})) {
          const at = v.first ?? new Date(y, mo - 1, da).getTime();
          if (!(started.get(id) <= at)) started.set(id, at);
        }
      }
    }
  }
  for (const f of st.files.values()) {
    for (const [key, d] of Object.entries(f.days)) {
      const out = days.get(key) ?? {
        day: key, byModel: {}, byFolder: {}, agents: {}, activeMinutes: 0, bySession: {}, hours: Array(24).fill(0), tools: {}, cache: {},
      };
      days.set(key, out);
      for (const [m, v] of Object.entries(d.byModel)) {
        const t = (out.byModel[m] ??= { tokens: 0, cost: 0, msgs: 0 });
        t.tokens += v.tokens; t.cost += v.cost; t.msgs += v.msgs;
      }
      for (const [k, v] of Object.entries(d.byFolder ?? {})) {
        if (!shown(k)) continue;
        const t = (out.byFolder[k] ??= { tokens: 0, cost: 0 });
        t.tokens += v.tokens; t.cost += v.cost;
      }
      for (const [k, v] of Object.entries(d.agents ?? {})) {
        const t = (out.agents[k] ??= { ok: 0, failed: 0 });
        t.ok += v.ok; t.failed += v.failed;
      }
      for (const [k, v] of Object.entries(d.bySession ?? {})) {
        if (!shown(v.folder)) continue;
        const t = (out.bySession[k] ??= { tokens: 0, cost: 0, minutes: 0, engine: v.engine, folder: v.folder, ...(started.get(k) < since ? { old: true } : {}) });
        t.tokens += v.tokens; t.cost += v.cost; t.minutes += v.minutes ?? 0;
      }
      for (const [k, v] of Object.entries(d.tools ?? {})) {
        const t = (out.tools[k] ??= { calls: 0, errors: 0 });
        t.calls += v.calls; t.errors += v.errors;
      }
      for (const [k, v] of Object.entries(d.cache ?? {})) {
        const t = (out.cache[k] ??= { reads: 0, saved: 0 });
        t.reads += v.reads; t.saved += v.saved;
      }
      (d.hours ?? []).forEach((n, h) => { out.hours[h] += n; });
      out.activeMinutes += d.activeMinutes;
    }
  }
  const list = [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  return { generatedAt: now, scanning: !st.firstDone, sources: st.sources, days: list };
}

/** Awaits a full scan (new and changed files only when a cache exists). */
export async function scanUsage(opts = {}) {
  const st = stateFor(opts);
  await (st.scan ?? startScan(st));
  return respond(st, opts.now ?? Date.now(), opts.hiddenFolders, opts.historySince);
}

/** Returns cached data at once; starts a background rescan at most every 60 s. */
export async function getUsage(opts = {}) {
  const st = stateFor(opts);
  if (!st.scan && Date.now() - st.lastScan >= RESCAN_MS) startScan(st).catch(() => {});
  return respond(st, opts.now ?? Date.now(), opts.hiddenFolders, opts.historySince);
}

/** Tests: forget in-memory state so the next call reloads the cache file. */
export function _resetUsage() { state = null; }

/** Increments each time a scan finishes. */
export const usageVersion = () => version;

// One entry per session; subagent transcripts fold into their parent.
function sessionIndex(st, names = {}) {
  const out = new Map();
  for (const [p, f] of st.files) {
    const sub = path.basename(path.dirname(p)) === "subagents";
    const s = out.get(f.session) ?? { id: f.session, engine: f.engine, touch: {}, cwd: null, first: null, last: null, files: [] };
    out.set(f.session, s);
    s.files.push(f);
    const m = f.meta ?? {};
    if (m.cwd && (!s.cwd || !sub)) s.cwd = m.cwd;
    if (m.first != null) s.first = Math.min(s.first ?? m.first, m.first);
    if (m.last != null) s.last = Math.max(s.last ?? m.last, m.last);
    for (const [d, n] of Object.entries(f.touch ?? {})) s.touch[d] = (s.touch[d] ?? 0) + n;
  }
  for (const s of out.values()) s.project = contentProject(s.touch, s.cwd, names).name;
  return out;
}

/** { sessionId: projectName } from memory; starts no scan.
 *  With extra = { ctx, input(id) -> { key, ask, title, git_branch, cwd } | null } each value is the topic detector result instead. */
export function sessionProjects(names = {}) {
  if (!state) return {};
  return Object.fromEntries([...sessionIndex(state, names)].map(([id, s]) => [id, s.project]));
}

/** { sessionId: { touch, cwd } } from memory, for the project detector; starts no scan. */
export function sessionFacts(names = {}) {
  if (!state) return {};
  return Object.fromEntries([...sessionIndex(state, names)].map(([id, s]) => [id, { touch: s.touch, cwd: s.cwd }]));
}

/** Per-hour, per-session facts for the dashboard. Background rescan like getUsage. */
export async function getFacts(opts = {}) {
  const { from, to, hiddenFolders = [], historySince = null, names = {}, titles = {}, host } = opts;
  const st = stateFor(opts);
  if (!st.scan && Date.now() - st.lastScan >= RESCAN_MS) startScan(st).catch(() => {});
  const hidden = hiddenFolders.map(segments).filter((h) => h.length > 0);
  const shown = (folder) => {
    const f = segments(folder);
    return !hidden.some((h) => f.some((_, i) => h.every((seg, j) => f[i + j] === seg)));
  };
  const inRange = (day) => (!from || day >= from) && (!to || day <= to);
  const since = Date.parse(historySince ?? "");
  const rows = new Map();
  const tools = new Map();
  const agents = new Map();
  const sessions = {};
  const active = new Map();
  const slot = (map, key, make) => map.get(key) ?? (map.set(key, make()), map.get(key));
  for (const s of sessionIndex(st, names).values()) {
    const folder = s.cwd ?? "unknown";
    const visible = shown(folder);
    let minutes = 0;
    let seen = false;
    for (const f of s.files) {
      for (const m of f.minutes) {
        const day = dayKey(m * 60_000);
        if (inRange(day)) slot(active, day, () => new Set()).add(m);
      }
      for (const [day, d] of Object.entries(f.days)) {
        if (!inRange(day) || !visible) continue;
        minutes += d.bySession?.[s.id]?.minutes ?? 0;
        for (const [key, v] of Object.entries(d.facts ?? {})) {
          const [hour, ...model] = key.split("|");
          const r = slot(rows, `${day}|${s.id}|${key}`, () => ({
            day, hour: Number(hour), session: s.id, engine: s.engine, host, model: model.join("|"), folder, project: s.project,
            input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 0, msgs: 0,
          }));
          r.input += v[0]; r.output += v[1]; r.cacheWrite += v[2]; r.cacheRead += v[3]; r.cost += v[4]; r.msgs += v[5];
          seen = true;
        }
        for (const [tool, v] of Object.entries(d.tools ?? {})) {
          const t = slot(tools, `${day}|${s.id}|${tool}`, () => ({ day, session: s.id, tool, calls: 0, errors: 0 }));
          t.calls += v.calls; t.errors += v.errors;
        }
        for (const [agent, v] of Object.entries(d.agents ?? {})) {
          const a = slot(agents, `${day}|${s.id}|${agent}`, () => ({ day, session: s.id, agent, ok: 0, failed: 0 }));
          a.ok += v.ok; a.failed += v.failed;
        }
      }
    }
    if (seen) {
      sessions[s.id] = {
        title: titles[s.id] ?? null, project: s.project, folder, engine: s.engine, host,
        started: s.first == null ? null : new Date(s.first).toISOString(),
        last: s.last == null ? null : new Date(s.last).toISOString(),
        agentMinutes: minutes, old: Number.isFinite(since) && s.first != null && s.first < since,
      };
    }
  }
  const sortKey = (r) => `${r.day}|${String(r.hour ?? 0).padStart(2, "0")}|${r.session}`;
  const sorted = (map) => [...map.values()].sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));
  const activeMinutes = Object.fromEntries([...active].sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, set]) => [d, set.size]));
  return {
    generatedAt: opts.now ?? Date.now(), historySince, scanning: !st.firstDone, rows: sorted(rows), sessions, activeMinutes,
    tools: sorted(tools).filter((t) => sessions[t.session]), agents: sorted(agents).filter((a) => sessions[a.session]),
  };
}
