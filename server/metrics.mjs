import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LESSONS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "lessons.md");
export const CORRECTIONS_QUEUE_PATH = "C:/Users/joshb/Documents/Library Nook/Operations/Corrections/Corrections Queue.md";
const MIN = 60000;
const BUCKETS = 120;

// USD per million tokens: input, output, cacheRead, cacheWrite (5-minute, 1.25x input), cacheWrite1h (2x input)
const PRICES = [
  ["opus", { input: 15, output: 75, cacheRead: 1.5, cacheWrite: 18.75, cacheWrite1h: 30 }], // unverified
  ["sonnet", { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75, cacheWrite1h: 6 }], // unverified
  ["haiku", { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25, cacheWrite1h: 2 }], // unverified
  ["gpt", { input: 1.25, output: 10, cacheRead: 0.125, cacheWrite: 1.25, cacheWrite1h: 2.5 }], // unverified
  ["codex", { input: 1.25, output: 10, cacheRead: 0.125, cacheWrite: 1.25, cacheWrite1h: 2.5 }], // unverified
];

const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const toMs = (v) => (v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(v));

// Trails without mirrored duplicates (subagent events are copied into the session trail with agent_id).
function trails(state) {
  const out = [];
  for (const s of Object.values(state?.sessions ?? {})) {
    out.push({ host: s.host, trail: (s.trail ?? []).filter((e) => !e.agent_id) });
    for (const sub of Object.values(s.subagents ?? {})) out.push({ host: s.host, trail: sub.trail ?? [] });
  }
  return out;
}

const localAppData = () => process.env.LOCALAPPDATA ?? process.cwd();
const eventsDir = () => process.env.AGENT_WATCH_DATA ?? path.join(localAppData(), "AgentWatch", "events");
const sessionsLogDir = () => process.env.AGENT_WATCH_SESSIONS ?? path.join(localAppData(), "AgentWatch", "sessions");
const midnight = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const addDays = (ms, n) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); };

// Parsed jsonl files, cached by size and mtime.
const fileCache = new Map();
function readJsonl(file) {
  try {
    const st = fs.statSync(file);
    const hit = fileCache.get(file);
    if (hit && hit.size === st.size && hit.mtime === st.mtimeMs) return hit.rows;
    const rows = [];
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      try { rows.push(JSON.parse(line)); } catch { /* skip bad line */ }
    }
    fileCache.set(file, { size: st.size, mtime: st.mtimeMs, rows });
    return rows;
  } catch {
    return [];
  }
}

// Raw hook events from the UTC day files that cover local time from..to (to exclusive).
function readEventDays(from, to) {
  const out = [];
  const f = new Date(from);
  for (let t = Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate()); t < to; t += 86400000) {
    out.push(...readJsonl(path.join(eventsDir(), `${new Date(t).toISOString().slice(0, 10)}.jsonl`)));
  }
  return out;
}

const emptyTok = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });
const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

// Usage from AssistantText events with ts in [from, to), deduped by message_id like the reducer.
// The model is the event's own, else the last one seen for the same host, session and agent.
function usageBetween(events, from, to) {
  const byModelTok = {};
  const lastModel = new Map();
  const seen = new Set();
  for (const ev of events) {
    const who = `${ev.host ?? ""}|${ev.session_id ?? ""}|${ev.agent_id ?? ""}`;
    const isText = (ev.event ?? ev.hook_event_name) === "AssistantText";
    const dupKey = isText && ev.message_id ? `${who}|${ev.message_id}` : null;
    const dup = dupKey && ev.usage && seen.has(dupKey);
    const m = ev.model ?? ev.message?.model;
    if (m && !dup) lastModel.set(who, m);
    if (!isText || !ev.usage || dup) continue;
    if (dupKey) seen.add(dupKey);
    const ts = toMs(ev.ts);
    if (!(ts >= from && ts < to)) continue;
    const u = ev.usage;
    const w1h = num(u.cache_creation?.ephemeral_1h_input_tokens);
    const t = (byModelTok[lastModel.get(who) ?? "unknown"] ??= emptyTok());
    t.input += num(u.input_tokens);
    t.output += num(u.output_tokens);
    t.cacheRead += num(u.cache_read_input_tokens);
    t.cacheWrite += u.cache_creation?.ephemeral_5m_input_tokens != null
      ? num(u.cache_creation.ephemeral_5m_input_tokens)
      : Math.max(0, num(u.cache_creation_input_tokens) - w1h);
    t.cacheWrite1h += w1h;
  }
  return sumTokens(byModelTok);
}

function sumTokens(byModelTok) {
  const byModel = {};
  let total = 0;
  let cost = 0;
  for (const [model, t] of Object.entries(byModelTok)) {
    const n = t.input + t.output;
    byModel[model] = n;
    total += n;
    const p = PRICES.find(([f]) => model.includes(f))?.[1];
    if (p) for (const k of Object.keys(p)) cost += ((t[k] ?? 0) * p[k]) / 1e6;
  }
  return { byModel, total, cost: Math.round(cost * 100) / 100 };
}

let lessonsCache = { mtime: 0, text: "" };
function readLessons() {
  try {
    const m = fs.statSync(LESSONS).mtimeMs;
    if (m !== lessonsCache.mtime) lessonsCache = { mtime: m, text: fs.readFileSync(LESSONS, "utf8") };
    return lessonsCache.text;
  } catch {
    return "";
  }
}

function readSessionLogs() {
  const dir = sessionsLogDir();
  const out = [];
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith(".jsonl")) continue;
      const id = f.slice(0, -6);
      for (const ev of readJsonl(path.join(dir, f))) out.push({ session_id: id, ...ev });
    }
  } catch { /* no sessions dir */ }
  return out;
}

const isErrorResult = (ev) => ev.isError === true || ev.is_error === true || String(ev.subtype ?? "").startsWith("error");

function readCorrections() {
  try { return fs.readFileSync(CORRECTIONS_QUEUE_PATH, "utf8"); } catch { return ""; }
}

// Entries are "### C-N | YYYY-MM-DD HH:MM | status" with an optional "- Status: ..." line.
// Counts approved or added entries whose header date or approval date is today.
function rulesChangedOn(text, today) {
  let n = 0;
  let cur = null;
  const flush = () => { if (cur && /^(approved|added)\b/i.test(cur.status) && cur.dates.includes(today)) n++; };
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(/^###\s+C-\d+\s*\|\s*(\d{4}-\d{2}-\d{2})(?:\s+\d{1,2}:\d{2})?\s*\|\s*(.*?)\s*$/);
    if (h) { flush(); cur = { status: h[2], dates: [h[1]] }; continue; }
    if (/^#{1,3}\s/.test(line)) { flush(); cur = null; continue; }
    const st = cur && line.match(/^\s*-\s*Status:\s*(.*?)\s*$/i);
    if (st) { cur.status = st[1]; cur.dates.push(...(st[1].match(/\d{4}-\d{2}-\d{2}/g) ?? [])); }
  }
  flush();
  return n;
}

export function computeMetrics(state, sessions, nowIn, opts = {}) {
  const now = toMs(nowIn);
  const today = dayKey(now);
  const dayStart = midnight(now);
  const yStart = addDays(dayStart, -1);
  const dayEnd = addDays(dayStart, 1);
  const events = opts.events ?? readEventDays(yStart, dayEnd);
  const tok = usageBetween(events, dayStart, dayEnd);
  const hostOf = new Map((sessions ?? []).map((s) => [s.id, s.host ?? s.meta?.host]));
  const results = (opts.sessionLogs ?? readSessionLogs()).filter((e) => e.type === "result" && dayKey(toMs(e.ts)) === today);
  const failed = results.filter(isErrorResult);
  const all = [];
  for (const s of Object.values(state?.sessions ?? {})) {
    // Workers whose stop event never arrived stay "working"; ignore them once their chat has been quiet for 30 minutes.
    const quiet = now - Date.parse(s.last_seen) > 30 * MIN;
    all.push(s, ...Object.values(s.subagents ?? {}).filter((w) => !(quiet && w.status === "working")));
  }

  const gaps = [];
  const start = now - BUCKETS * MIN;
  const activity = Array.from({ length: BUCKETS }, (_, i) => ({ t: start + i * MIN, byHost: { "MAIN-PC": 0, "STREAM-PC": 0 } }));
  for (const { host, trail } of trails(state)) {
    trail.forEach((e, i) => {
      const ts = toMs(e.ts);
      const b = Math.floor((ts - start) / MIN);
      if (b >= 0 && b < BUCKETS) activity[b].byHost[host] = (activity[b].byHost[host] ?? 0) + 1;
      if (e.kind === "ask" && dayKey(ts) === today) {
        const next = trail.slice(i + 1).find((x) => x.kind === "say");
        if (next) gaps.push(toMs(next.ts) - ts);
      }
    });
  }
  gaps.sort((a, b) => a - b);
  const mid = gaps.length >> 1;
  const median = gaps.length ? (gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2) : null;

  const lessons = (opts.lessonsText ?? readLessons()).split(/\r?\n/).filter((l) => l.startsWith(`- ${today}`)).length;

  const yTotal = opts.yesterdayTokens !== undefined ? opts.yesterdayTokens : usageBetween(events, yStart, dayStart).total;
  let tokenChange = { text: "No token data from yesterday", value: null };
  if (yTotal) {
    const pct = Math.round(((tok.total - yTotal) / yTotal) * 100);
    tokenChange = { text: `Token use ${pct >= 0 ? "up" : "down"} ${Math.abs(pct)}% vs yesterday`, value: pct };
  }

  const byHost = {};
  for (const s of failed) {
    const h = s.host ?? hostOf.get(s.session_id) ?? "unknown";
    byHost[h] = (byHost[h] ?? 0) + 1;
  }
  const rules = rulesChangedOn(opts.correctionsText ?? readCorrections(), today);
  const failText = failed.length
    ? Object.entries(byHost).map(([h, n]) => `${n} failed run${n === 1 ? "" : "s"} on ${h}`).join(", ")
    : "No failed runs today";

  return {
    agentsWorking: all.filter((w) => w.status === "working").length,
    waitingOnYou: all.filter((w) => w.status === "waiting").length,
    tokensToday: { byModel: tok.byModel, total: tok.total },
    costToday: tok.cost,
    chatsFinished: results.length - failed.length,
    chatsFailed: failed.length,
    medianFirstReplyMs: median,
    activity,
    changes: [
      { text: `${lessons} rule${lessons === 1 ? "" : "s"} added today`, value: lessons },
      tokenChange,
      { text: failText, value: failed.length },
      { text: `${rules} rule${rules === 1 ? "" : "s"} changed today`, value: rules },
    ],
  };
}
