import fs from "node:fs";
import os from "node:os";
import { platform, envVar } from "./platform.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dashboardActivity, estimatedCost, tokenCount } from "../web/src/numbers.ts";
import { setMachines } from "../web/src/machines.ts";
import { dayKey, num } from "./usage.mjs";

const LESSONS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "lessons.md");
const MIN = 60000;
const BUCKETS = 120;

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

const eventsDir = () => envVar("DATA") ?? platform.dataPath("events");
const sessionsLogDir = () => envVar("SESSIONS") ?? platform.dataPath("sessions");
const midnight = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const addDays = (ms, n) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); };

// Parsed rows per file. Each computeMetrics call drops the files it did not read, so old day files leave memory.
const fileCache = new Map();
let read = new Set();
export const _cachedFiles = () => [...fileCache.keys()];
function readJsonl(file, keep = () => true) {
  read.add(file);
  try {
    const st = fs.statSync(file);
    const hit = fileCache.get(file);
    if (hit && hit.size === st.size && hit.mtime === st.mtimeMs) return hit.rows;
    const rows = [];
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      try { const row = JSON.parse(line); if (keep(row)) rows.push(row); } catch { /* skip bad line */ }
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
    const n = tokenCount(t);
    byModel[model] = n;
    total += n;
    cost += estimatedCost(model, t);
  }
  return { byModel, total, tokensByModel: byModelTok, cost: Math.round(cost * 100) / 100 };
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
      for (const ev of readJsonl(path.join(dir, f), (e) => e.type === "result")) out.push({ session_id: id, ...ev });
    }
  } catch { /* no sessions dir */ }
  return out;
}

const isErrorResult = (ev) => ev.isError === true || ev.is_error === true || String(ev.subtype ?? "").startsWith("error");

function readCorrections(file) {
  try { return fs.readFileSync(file, "utf8"); } catch { return ""; }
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

// Yesterday's wall-clock time, built from calendar fields so a DST change does not shift the window.
const sameTimeYesterday = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()).getTime(); };

// opts.machines (from canopy.json) names the local host for engine workers and seeds the activity buckets.
// opts.correctionsQueue is the corrections file; with neither it nor opts.correctionsText the "rules changed" line is left out.
export function computeMetrics(state, sessions, nowIn, opts = {}) {
  const now = toMs(nowIn);
  read = new Set();
  const today = dayKey(now);
  const dayStart = midnight(now);
  const yStart = addDays(dayStart, -1);
  const dayEnd = addDays(dayStart, 1);
  const events = opts.events ?? readEventDays(yStart, dayEnd);
  const tok = usageBetween(events, dayStart, dayEnd);
  const hostOf = new Map((sessions ?? []).map((s) => [s.id, s.host ?? s.meta?.host]));
  const results = (opts.sessionLogs ?? readSessionLogs()).filter((e) => e.type === "result" && dayKey(toMs(e.ts)) === today);
  const failed = results.filter(isErrorResult);
  for (const f of fileCache.keys()) if (!read.has(f)) fileCache.delete(f);
  // A chat counts once however many turns it finished; CLI chats count when they end today.
  const hosted = new Set((sessions ?? []).map((s) => s.claudeSessionId).filter(Boolean));
  const finished = new Set(results.filter((e) => !isErrorResult(e)).map((e) => `live:${e.session_id}`));
  for (const s of Object.values(state?.sessions ?? {})) {
    if (s.status === "ended" && dayKey(toMs(s.last_seen)) === today && !hosted.has(s.session_id)) finished.add(`${s.host}:${s.session_id}`);
  }
  if (opts.machines) setMachines({ user: "", setupDone: true, machines: opts.machines });
  const live = dashboardActivity(state ?? { sessions: {} }, sessions ?? [], now);

  const gaps = [];
  const start = Math.floor(now / MIN) * MIN - (BUCKETS - 1) * MIN;
  const activity = Array.from({ length: BUCKETS }, (_, i) => ({ t: start + i * MIN, byHost: Object.fromEntries((opts.machines ?? []).map((m) => [m.name, 0])) }));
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

  const yTotal = opts.yesterdayTokens !== undefined ? opts.yesterdayTokens : usageBetween(events, yStart, sameTimeYesterday(now)).total;
  let tokenChange = { text: "No token data from yesterday", value: null };
  if (yTotal) {
    const pct = Math.round(((tok.total - yTotal) / yTotal) * 100);
    tokenChange = { text: `Token use ${pct >= 0 ? "up" : "down"} ${Math.abs(pct)}% vs this time yesterday`, value: pct };
  }

  const byHost = {};
  for (const s of failed) {
    const h = s.host ?? hostOf.get(s.session_id) ?? "unknown";
    byHost[h] = (byHost[h] ?? 0) + 1;
  }
  const correctionsText = opts.correctionsText ?? (opts.correctionsQueue ? readCorrections(opts.correctionsQueue) : null);
  const rules = correctionsText === null ? null : rulesChangedOn(correctionsText, today);
  const failText = failed.length
    ? Object.entries(byHost).map(([h, n]) => `${n} failed run${n === 1 ? "" : "s"} on ${h}`).join(", ")
    : "No failed runs today";

  return {
    agentsWorking: live.agentsWorking,
    waitingOnYou: live.waitingOnYou,
    tokensToday: { byModel: tok.byModel, total: tok.total, tokensByModel: tok.tokensByModel, excludesCacheReads: true },
    costToday: tok.cost,
    chatsFinished: finished.size,
    chatsFailed: failed.length,
    medianFirstReplyMs: median,
    activity,
    changes: [
      { text: `${lessons} rule${lessons === 1 ? "" : "s"} added today`, value: lessons },
      tokenChange,
      { text: failText, value: failed.length },
      ...(rules === null ? [] : [{ text: `${rules} rule${rules === 1 ? "" : "s"} changed today`, value: rules }]),
    ],
  };
}
