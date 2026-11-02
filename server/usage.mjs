import { claudeProjects, codexSessions } from "./homes.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { estimatedCost, tokenCount } from "../web/src/numbers.ts";

export const CACHE_VERSION = 6;
const DAY_MS = 86_400_000;
const RESCAN_MS = 60_000;
const FIRST_SCAN_WRITE_MS = 30_000;
const ID_MEMORY = 64;
const NL = 0x0a;
const CLAUDE_MARKS = [Buffer.from('"usage"'), Buffer.from('"tool_result"')];
const TOOL_ID_MEMORY = 256;
const CODEX_MARKS = [Buffer.from('"turn_context"'), Buffer.from('"session_meta"'), Buffer.from('"token_count"'),
  Buffer.from('"function_call"'), Buffer.from('"custom_tool_call"')];

const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

function resolveOpts(opts = {}) {
  const home = os.homedir();
  return {
    claudeRoot: opts.claudeRoot ?? claudeProjects(),
    codexRoot: opts.codexRoot ?? codexSessions(),
    cachePath: opts.cachePath ?? process.env.AGENT_WATCH_USAGE_CACHE
      ?? path.join(process.env.LOCALAPPDATA ?? home, "AgentWatch", "usage-cache.json"),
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

const UUID_TAIL = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i;

// Claude: transcript name; a subagent transcript under <sessionId>/subagents/ counts toward its parent.
// Codex: the trailing UUID of rollout-<timestamp>-<uuid>.jsonl.
function sessionOf(file, engine) {
  if (engine === "codex") return file.match(UUID_TAIL)?.[1] ?? path.basename(file, ".jsonl");
  const dir = path.dirname(file);
  if (path.basename(dir) === "subagents") return path.basename(path.dirname(dir));
  return path.basename(file, ".jsonl");
}

const newFileState = (engine, session) => ({
  engine, session, size: 0, mtimeMs: 0, offset: 0, ids: [], pending: {}, calls: {}, toolIds: [], codex: { model: null, cwd: null, last: null }, minutes: new Set(), days: {},
});

function dayOf(fileState, ms) {
  const key = dayKey(ms);
  return (fileState.days[key] ??= {
    byModel: {}, byFolder: {}, agents: {}, activeMinutes: 0, bySession: {}, hours: Array(24).fill(0), tools: {}, cache: {},
  });
}

const toolOf = (fileState, ms, name) => (dayOf(fileState, ms).tools[name] ??= { calls: 0, errors: 0 });

function addCache(fileState, ms, model, reads, saved) {
  if (!reads) return;
  const c = (dayOf(fileState, ms).cache[model] ??= { reads: 0, saved: 0 });
  c.reads += reads; c.saved += saved;
}

function addUsage(fileState, ms, model, folder, tokens, cost) {
  const day = dayOf(fileState, ms);
  const m = (day.byModel[model] ??= { tokens: 0, cost: 0, msgs: 0 });
  m.tokens += tokens; m.cost += cost; m.msgs++;
  const f = (day.byFolder[folder] ??= { tokens: 0, cost: 0 });
  f.tokens += tokens; f.cost += cost;
  const s = (day.bySession[fileState.session] ??= { tokens: 0, cost: 0, minutes: 0, engine: fileState.engine, folder });
  s.tokens += tokens; s.cost += cost;
  s.first = Math.min(s.first ?? ms, ms);
  const minute = Math.floor(ms / 60_000);
  if (!fileState.minutes.has(minute)) {
    fileState.minutes.add(minute);
    day.activeMinutes++;
    s.minutes = (s.minutes ?? 0) + 1;
    day.hours[new Date(ms).getHours()]++;
  }
}

function claudeLine(fs_, buf) {
  const pendingIds = Object.keys(fs_.calls);
  const hasUsage = buf.includes(CLAUDE_MARKS[0]);
  const hasResult = pendingIds.length > 0 && buf.includes(CLAUDE_MARKS[1]) && pendingIds.some((id) => buf.includes(id));
  if (!hasUsage && !hasResult) return;
  let line;
  try { line = JSON.parse(buf.toString("utf8")); } catch { return; }
  const ms = Date.parse(line.timestamp);
  if (!Number.isFinite(ms)) return;
  const msg = line.message;
  const content = Array.isArray(msg?.content) ? msg.content : [];
  if (msg?.role === "assistant") {
    for (const block of content) {
      if (block?.type !== "tool_use" || !block.id || !block.name) continue;
      if (block.name === "Agent" || block.name === "Task") fs_.pending[block.id] = block.input?.subagent_type || "general-purpose";
      // Claude Code writes a message once per content block; each tool_use id counts once.
      if (fs_.toolIds.includes(block.id)) continue;
      fs_.toolIds.push(block.id);
      if (fs_.toolIds.length > TOOL_ID_MEMORY) fs_.toolIds.shift();
      fs_.calls[block.id] = block.name;
      toolOf(fs_, ms, block.name).calls++;
    }
    const u = msg.usage;
    if (!u || !msg.model || msg.model === "<synthetic>") return;
    if (msg.id) {
      if (fs_.ids.includes(msg.id)) return;
      fs_.ids.push(msg.id);
      if (fs_.ids.length > ID_MEMORY) fs_.ids.shift();
    }
    const w1h = num(u.cache_creation?.ephemeral_1h_input_tokens);
    const t = {
      input: num(u.input_tokens),
      output: num(u.output_tokens),
      cacheRead: num(u.cache_read_input_tokens),
      cacheWrite: u.cache_creation?.ephemeral_5m_input_tokens != null
        ? num(u.cache_creation.ephemeral_5m_input_tokens)
        : Math.max(0, num(u.cache_creation_input_tokens) - w1h),
      cacheWrite1h: w1h,
    };
    addUsage(fs_, ms, msg.model, line.cwd ?? "unknown", tokenCount(t), estimatedCost(msg.model, t));
    const saved = msg.model.startsWith("claude")
      ? estimatedCost(msg.model, { input: t.cacheRead }) - estimatedCost(msg.model, { cacheRead: t.cacheRead }) : 0;
    addCache(fs_, ms, msg.model, t.cacheRead, saved);
    return;
  }
  for (const block of content) {
    if (block?.type !== "tool_result") continue;
    const name = fs_.calls[block.tool_use_id];
    if (name) {
      delete fs_.calls[block.tool_use_id];
      if (block.is_error === true) toolOf(fs_, ms, name).errors++;
    }
    const type = block?.type === "tool_result" && fs_.pending[block.tool_use_id];
    if (!type) continue;
    delete fs_.pending[block.tool_use_id];
    const a = (dayOf(fs_, ms).agents[type] ??= { ok: 0, failed: 0 });
    if (block.is_error === true) a.failed++; else a.ok++;
  }
}

function codexLine(fs_, buf) {
  if (!CODEX_MARKS.some((m) => buf.includes(m))) return;
  let line;
  try { line = JSON.parse(buf.toString("utf8")); } catch { return; }
  const p = line.payload ?? {};
  const c = fs_.codex;
  if (line.type === "turn_context") {
    if (p.model) c.model = p.model;
    if (p.cwd) c.cwd = p.cwd;
    return;
  }
  if (line.type === "session_meta") {
    if (p.cwd && !c.cwd) c.cwd = p.cwd;
    return;
  }
  const ms = Date.parse(line.timestamp);
  if (!Number.isFinite(ms)) return;
  // Codex logs no reliable failure flag on tool output, so errors stay 0.
  if (line.type === "response_item" && (p.type === "function_call" || p.type === "custom_tool_call") && p.name) {
    toolOf(fs_, ms, p.name).calls++;
    return;
  }
  if (line.type !== "event_msg" || p.type !== "token_count" || !p.info?.last_token_usage) return;
  const u = p.info.last_token_usage;
  // Codex re-emits the same token_count; the cumulative total only repeats on a re-emit.
  const key = JSON.stringify(p.info.total_token_usage ?? u);
  if (key === c.last) return;
  c.last = key;
  const tokens = Math.max(0, num(u.input_tokens) - num(u.cached_input_tokens)) + num(u.output_tokens);
  addUsage(fs_, ms, c.model ?? "unknown", c.cwd ?? "unknown", tokens, 0);
  addCache(fs_, ms, c.model ?? "unknown", num(u.cached_input_tokens), 0);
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

function loadCache(cachePath) {
  try {
    const raw = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    // An older version keeps its rollups: files still on disk are read again from the start
    // (size -1 and no head never match), and deleted transcripts keep the history they had.
    const stale = raw.version !== CACHE_VERSION;
    return new Map(Object.entries(raw.files ?? {}).map(([p, f]) => [p, { ...f, minutes: new Set(f.minutes), ...(stale ? { size: -1, head: null } : {}) }]));
  } catch {
    return new Map();
  }
}

function writeCache(cachePath, files) {
  try { writeCacheFile(cachePath, files); } catch { /* disk full or locked; the next scan retries */ }
}

function writeCacheFile(cachePath, files) {
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  const tmp = `${cachePath}.${process.pid}.tmp`;
  const body = { version: CACHE_VERSION, files: Object.fromEntries(files) };
  fs.writeFileSync(tmp, JSON.stringify(body, (_, v) => (v instanceof Set ? [...v] : v)));
  fs.renameSync(tmp, cachePath);
}

let state = null;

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
  // Claude Code deletes old transcripts; keep their rollups so the year view keeps its history.
  for (const [p, f] of st.files) if (!live.has(p)) f.gone = true;
  const oldest = dayKey(Date.now() - 400 * DAY_MS);
  for (const [p, f] of st.files) {
    for (const key of Object.keys(f.days)) if (key < oldest) delete f.days[key];
    const firstMinute = Math.floor((Date.now() - 400 * DAY_MS) / 60_000);
    for (const m of f.minutes) if (m < firstMinute) f.minutes.delete(m);
    if (f.gone && !Object.keys(f.days).length) st.files.delete(p);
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
        work.offset = await readLines(file, work.offset, (buf) => handler(work, buf));
        work.size = stat.size;
        work.head = head;
        work.mtimeMs = stat.mtimeMs;
        st.files.set(file, work);
      } catch {
        continue;
      }
    }
    counts[engine].scanned++;
    tally();
    if (first && Date.now() - st.lastWrite >= FIRST_SCAN_WRITE_MS) {
      writeCache(cachePath, st.files);
      st.lastWrite = Date.now();
    }
  }
  writeCache(cachePath, st.files);
  st.lastWrite = Date.now();
  st.firstDone = true;
}

function startScan(st) {
  st.lastScan = Date.now();
  st.scan = runScan(st).finally(() => { st.scan = null; });
  return st.scan;
}

const segments = (f) => String(f).replaceAll("\\", "/").toLowerCase().split("/").filter(Boolean);

function respond(st, now, hiddenFolders = [], historySince = null) {
  // Entries match whole path segments, so "C:/proj/a" never hides "C:/proj/agent-watch".
  const hidden = hiddenFolders.map(segments).filter((h) => h.length > 0);
  const shown = (folder) => {
    const f = segments(folder);
    return !hidden.some((h) => f.some((_, i) => h.every((seg, j) => f[i + j] === seg)));
  };
  const cutoff = dayKey(now - 365 * DAY_MS);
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
      if (key < cutoff) continue;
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
