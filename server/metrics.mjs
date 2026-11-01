import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { reduce, emptyState } from "../shared/reduce.mjs";

const LESSONS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "lessons.md");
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

// Every session and subagent in the state.
function workers(state) {
  const out = [];
  for (const s of Object.values(state?.sessions ?? {})) out.push(s, ...Object.values(s.subagents ?? {}));
  return out;
}

// Trails without mirrored duplicates (subagent events are copied into the session trail with agent_id).
function trails(state) {
  const out = [];
  for (const s of Object.values(state?.sessions ?? {})) {
    out.push({ host: s.host, trail: (s.trail ?? []).filter((e) => !e.agent_id) });
    for (const sub of Object.values(s.subagents ?? {})) out.push({ host: s.host, trail: sub.trail ?? [] });
  }
  return out;
}

function sumTokens(state) {
  const byModel = {};
  let total = 0;
  let cost = 0;
  for (const w of workers(state)) {
    // Each worker's own tokens only; a subagent is never folded into its parent.
    const entries = w.tokensByModel ? Object.entries(w.tokensByModel) : [[w.model ?? "unknown", w.tokens ?? {}]];
    for (const [model, t] of entries) {
      const n = (t.input ?? 0) + (t.output ?? 0);
      byModel[model] = (byModel[model] ?? 0) + n;
      total += n;
      const p = PRICES.find(([f]) => model.includes(f))?.[1];
      if (p) for (const k of Object.keys(p)) cost += ((t[k] ?? 0) * p[k]) / 1e6;
    }
  }
  if (byModel.unknown === 0) delete byModel.unknown;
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

const yesterdayCache = new Map();
function yesterdayTotal(date) {
  if (yesterdayCache.has(date)) return yesterdayCache.get(date);
  let total = null;
  try {
    const dir = process.env.AGENT_WATCH_DATA ?? path.join(process.env.LOCALAPPDATA ?? process.cwd(), "AgentWatch", "events");
    let st = emptyState();
    for (const line of fs.readFileSync(path.join(dir, `${date}.jsonl`), "utf8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      try { st = reduce(st, JSON.parse(line)); } catch { /* skip bad line */ }
    }
    total = sumTokens(st).total;
  } catch { /* missing file */ }
  yesterdayCache.set(date, total);
  return total;
}

export function computeMetrics(state, sessions, nowIn, opts = {}) {
  const now = toMs(nowIn);
  const today = dayKey(now);
  const all = workers(state);
  const tok = sumTokens(state);
  const list = (sessions ?? []).filter((s) => dayKey(toMs(s.last ?? s.created)) === today);
  const failed = list.filter((s) => s.status === "error");

  const gaps = [];
  const start = now - BUCKETS * MIN;
  const activity = Array.from({ length: BUCKETS }, (_, i) => ({ t: start + i * MIN, byHost: { "MAIN-PC": 0, "STREAM-PC": 0 } }));
  for (const { host, trail } of trails(state)) {
    trail.forEach((e, i) => {
      const ts = toMs(e.ts);
      const b = Math.floor((ts - start) / MIN);
      if (b >= 0 && b < BUCKETS) activity[b].byHost[host] = (activity[b].byHost[host] ?? 0) + 1;
      if (e.kind === "ask" && dayKey(ts) === today) {
        const next = trail.slice(i + 1).find((x) => x.kind !== "ask");
        if (next) gaps.push(toMs(next.ts) - ts);
      }
    });
  }
  gaps.sort((a, b) => a - b);
  const mid = gaps.length >> 1;
  const median = gaps.length ? (gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2) : null;

  const lessons = (opts.lessonsText ?? readLessons()).split(/\r?\n/).filter((l) => l.startsWith(`- ${today}`)).length;

  const yTotal = opts.yesterdayTokens !== undefined ? opts.yesterdayTokens : yesterdayTotal(dayKey(now - 86400000));
  let tokenChange = { text: "No token data from yesterday", value: null };
  if (yTotal) {
    const pct = Math.round(((tok.total - yTotal) / yTotal) * 100);
    tokenChange = { text: `Token use ${pct >= 0 ? "up" : "down"} ${Math.abs(pct)}% vs yesterday`, value: pct };
  }

  const byHost = {};
  for (const s of failed) {
    const h = s.host ?? s.meta?.host ?? "unknown";
    byHost[h] = (byHost[h] ?? 0) + 1;
  }
  const failText = failed.length
    ? Object.entries(byHost).map(([h, n]) => `${n} failed run${n === 1 ? "" : "s"} on ${h}`).join(", ")
    : "No failed runs today";

  return {
    agentsWorking: all.filter((w) => w.status === "working").length,
    waitingOnYou: all.filter((w) => w.status === "waiting").length,
    tokensToday: { byModel: tok.byModel, total: tok.total },
    costToday: tok.cost,
    chatsFinished: list.filter((s) => s.status === "stopped").length,
    chatsFailed: failed.length,
    medianFirstReplyMs: median,
    activity,
    changes: [
      { text: `${lessons} rule${lessons === 1 ? "" : "s"} added today`, value: lessons },
      tokenChange,
      { text: failText, value: failed.length },
    ],
  };
}
