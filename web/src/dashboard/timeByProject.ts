import type { Session } from '../../../shared/types';
import { isWorking, sessionCost, tokenCount } from '../numbers';
import { inFolder } from '../projects/folder';
import { breakdown, dataSetWindow, filterFacts, isSubscription, metricTotal, type BreakdownRow, type DataSet, type Facts, type Metric } from './facts';
import { dayKey, type UsageRange } from './usageMath';
import type { UsageDay } from './usageTypes';

/**
 * Time per project and topic. Chats on this PC come from the usage scan (transcripts), which reaches back a year: a chat's
 * time is the number of minutes in which it wrote a message. Chats on other PCs only exist as hook events, which the server
 * keeps for today and yesterday, so their time is the span between events (a pause over five minutes counts as five).
 */
export const GAP_CAP_MS = 5 * 60_000;
const NO_TRAIL_CAP_MS = 2 * 60 * 60_000;
const MINUTE = 60_000;
const RANGE_DAYS: Partial<Record<UsageRange, number>> = { today: 1, days7: 7, days30: 30 };

export type Interval = [number, number];
export type ProjectRef = { id: string; name: string; host: string; folder: string | null; folders?: Record<string, string>; color: string | null; archived?: boolean };
export type Window = { from: number; to: number; prevFrom: number; prevTo: number; days: number };
export type Slice = { id: string | null; name: string; color: string | null; ms: number; chats: number; tokens: number; cost: number; share: number; /** Cost is 0 because the models run on a subscription. */ subscription?: boolean };
export type Period = { ms: number; chats: number; finished: number; agents: number };
export type Bucket = { from: number; ms: number };
export type Productivity = {
  cur: Period; prev: Period; buckets: Bucket[]; bucketUnit: 'hour' | 'day';
  byProject: Slice[]; byTopic: Slice[];
};
export type Input = { usage: UsageDay[]; sessions: Record<string, Session>; local: string; projects: ProjectRef[] };

const shiftDays = (t: number, days: number) => {
  const d = new Date(t);
  d.setDate(d.getDate() + days);
  return d.getTime();
};
const startOfDay = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

/** Today, 7 days or 30 days ending now, and the same-length stretch right before it. Longer ranges fall back to 30 days. */
export function windowOf(range: UsageRange, now: number): Window {
  const days = RANGE_DAYS[range] ?? 30;
  const from = shiftDays(startOfDay(now), -(days - 1));
  return { from, to: now, prevFrom: shiftDays(from, -days), prevTo: from - 1, days };
}

/** Stretches in which a chat worked, from its events. Used for chats on other PCs. */
export function activeIntervals(s: Pick<Session, 'status' | 'started' | 'last_seen' | 'trail'>, now: number): Interval[] {
  const trail = s.trail ?? [];
  const stamps = [s.started, s.last_seen, ...trail.map((e) => e.ts)].map((t) => Date.parse(t ?? '')).filter(Number.isFinite).sort((a, b) => a - b);
  if (stamps.length === 0) return [];
  if (isWorking(s, now)) stamps.push(now);
  if (trail.length < 2) {
    const start = stamps[0], end = stamps[stamps.length - 1];
    return end > start ? [[start, Math.min(end, start + NO_TRAIL_CAP_MS)]] : [];
  }
  const out: Interval[] = [];
  for (let i = 1; i < stamps.length; i++) {
    const a = stamps[i - 1], b = stamps[i];
    if (b > a) out.push([a, Math.min(b, a + GAP_CAP_MS)]);
  }
  return out;
}

export const overlap = (iv: Interval[], from: number, to: number) =>
  iv.reduce((ms, [a, b]) => ms + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0);

/** The project a chat belongs to: same host and cwd inside its folder; the deepest folder wins, a folderless project matches its whole host last. */
export function projectOf(host: string, cwd: string, projects: ProjectRef[]): ProjectRef | null {
  let best: ProjectRef | null = null, bestScore = -2;
  for (const p of projects) {
    if (p.archived) continue;
    const own = p.folders?.[host];
    if (own === undefined && p.host !== host) continue;
    const folder = own !== undefined ? own : p.folder;
    if (!inFolder(cwd, folder)) continue;
    const score = folder ? folder.replace(/[\\/]+$/, '').length : -1;
    if (score > bestScore) { best = p; bestScore = score; }
  }
  return best;
}

const segments = (p: string) => p.split(String.fromCharCode(92)).join('/').replace(/\/+$/, '').split('/').filter(Boolean);
// Names the app and its lanes give worktree folders: batch4, lane-2, wt_fix, worktree-a. A plain word such as scratchpad or lanes is a folder.
const WORKTREE = /^(batch|lane|wt|worktree|tmp|scratch)([-_ ]\w+|\d\w*)?$/i;

/** A short topic for a folder: its name, or the parent's name (without a -lanes or -worktrees suffix) for a worktree or lane folder. */
export function topicOf(cwd: string): string {
  const parts = segments(cwd);
  if (parts.length === 0) return 'Unknown';
  let name = parts[parts.length - 1];
  if (parts.length > 1 && (WORKTREE.test(name) || /^[a-f0-9]{7,}$/i.test(name))) name = parts[parts.length - 2];
  return name.replace(/[-_ ](lanes?|worktrees?|wt)$/i, '') || name;
}

type Contribution = { id: string; host: string; cwd: string; ms: number; tokens: number; cost: number; agents: number };

const sessionTokens = (s: Session) => [s, ...Object.values(s.subagents ?? {})].reduce((n, w) => n + tokenCount(w.tokens), 0);
const isRemote = (s: Session, local: string) => s.host !== local && !(s as { headless?: boolean }).headless;

/** Everything done between two instants, one entry per chat. */
function gather(input: Input, from: number, to: number, now: number): Contribution[] {
  const fromKey = dayKey(from), toKey = dayKey(to);
  const byId = new Map<string, Contribution>();
  let agents = 0;
  for (const d of input.usage) {
    if (d.day < fromKey || d.day > toKey) continue;
    for (const a of Object.values(d.agents ?? {})) agents += a.ok + a.failed;
    for (const [id, v] of Object.entries(d.bySession ?? {})) {
      if (v.old) continue;
      const c = byId.get(id) ?? { id, host: input.local, cwd: v.folder, ms: 0, tokens: 0, cost: 0, agents: 0 };
      c.ms += (v.minutes ?? 0) * MINUTE; c.tokens += v.tokens; c.cost += v.cost;
      byId.set(id, c);
    }
  }
  const out = [...byId.values()];
  for (const s of Object.values(input.sessions)) {
    if (!isRemote(s, input.local)) continue;
    const iv = activeIntervals(s, now);
    const ms = overlap(iv, from, to);
    const started = Object.values(s.subagents ?? {}).filter((a) => { const t = Date.parse(a.started); return t >= from && t <= to; }).length;
    if (ms <= 0 && started === 0) continue;
    const share = ms / (overlap(iv, 0, Infinity) || 1);
    out.push({ id: s.session_id || s.key, host: s.host, cwd: s.cwd ?? '', ms, tokens: sessionTokens(s) * share, cost: sessionCost(s) * share, agents: started });
  }
  // Agent dispatches are counted per day, not per chat, so they ride on the first entry.
  if (agents > 0) {
    if (out.length === 0) out.push({ id: '', host: input.local, cwd: '', ms: 0, tokens: 0, cost: 0, agents: 0 });
    out[0] = { ...out[0], agents: out[0].agents + agents };
  }
  return out;
}

const MAX_SLICES = 7;

function rank(map: Map<string, Slice>, total: number, extraName: string): Slice[] {
  const all = [...map.values()].filter((x) => x.ms > 0).sort((a, b) => b.ms - a.ms);
  const head = all.slice(0, MAX_SLICES);
  const rest = all.slice(MAX_SLICES);
  if (rest.length) head.push(rest.reduce<Slice>((o, x) => ({ ...o, ms: o.ms + x.ms, chats: o.chats + x.chats, tokens: o.tokens + x.tokens, cost: o.cost + x.cost }),
    { id: null, name: extraName, color: null, ms: 0, chats: 0, tokens: 0, cost: 0, share: 0 }));
  return head.map((x) => ({ ...x, share: total ? x.ms / total : 0 }));
}

/** Productivity numbers and the time breakdown for one range, with the previous stretch for comparison. */
export function productivity(input: Input, range: UsageRange, now: number): Productivity {
  const w = windowOf(range, now);
  const running = new Set(Object.values(input.sessions).filter((s) => s.status === 'waiting' || isWorking(s, now)).map((s) => s.session_id));
  const measure = (c: Contribution[]): Period => {
    const worked = c.filter((x) => x.ms > 0);
    return { ms: worked.reduce((n, x) => n + x.ms, 0), chats: worked.length, finished: worked.filter((x) => !running.has(x.id)).length, agents: c.reduce((n, x) => n + x.agents, 0) };
  };
  const cur = gather(input, w.from, w.to, now);
  const byProject = new Map<string, Slice>(), byTopic = new Map<string, Slice>();
  const add = (map: Map<string, Slice>, key: string, base: Pick<Slice, 'id' | 'name' | 'color'>, c: Contribution) => {
    const x = map.get(key) ?? { ...base, ms: 0, chats: 0, tokens: 0, cost: 0, share: 0 };
    x.ms += c.ms; x.chats++; x.tokens += c.tokens; x.cost += c.cost;
    map.set(key, x);
  };
  for (const c of cur) {
    if (c.ms <= 0) continue;
    const p = projectOf(c.host, c.cwd, input.projects);
    add(byProject, p?.id ?? '', p ? { id: p.id, name: p.name, color: p.color } : { id: null, name: 'No project', color: null }, c);
    const topic = topicOf(c.cwd);
    add(byTopic, topic.toLowerCase(), { id: null, name: topic, color: null }, c);
  }
  const period = measure(cur);
  const unit = range === 'today' ? 'hour' : 'day';
  const remote = Object.values(input.sessions).filter((s) => isRemote(s, input.local)).map((s) => activeIntervals(s, now));
  const buckets: Bucket[] = Array.from({ length: unit === 'hour' ? 24 : w.days }, (_, i) => {
    const from = unit === 'hour' ? w.from + i * 3_600_000 : shiftDays(w.from, i);
    const to = unit === 'hour' ? from + 3_600_000 : shiftDays(from, 1);
    const day = input.usage.find((d) => d.day === dayKey(from));
    const local = unit === 'hour' ? (day?.hours?.[i] ?? 0) : (day?.activeMinutes ?? 0);
    return { from, ms: local * MINUTE + remote.reduce((n, iv) => n + overlap(iv, from, to), 0) };
  });
  return {
    cur: period, prev: measure(gather(input, w.prevFrom, w.prevTo, now)), buckets, bucketUnit: unit,
    byProject: rank(byProject, period.ms, 'Other projects'), byTopic: rank(byTopic, period.ms, 'Other topics'),
  };
}

/** Percent change against the previous period, or null when there is nothing to compare with. */
export function pctChange(cur: number, prev: number): number | null {
  if (prev <= 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

export function fmtDuration(ms: number): string {
  const m = Math.round(ms / MINUTE);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

// ---- From usage facts (content projects, wall-clock active time) ----

export type StatKey = 'active' | 'agent' | 'finished' | 'agents';
export type FactsPeriod = { activeMin: number; agentMin: number; chats: number; finished: number; agents: number };
export type SeriesPoint = { day: string; value: number };
export type FactsProductivity = {
  cur: FactsPeriod; prev: FactsPeriod | null;
  series: Record<StatKey, SeriesPoint[]>;
  byProject: Slice[]; byFolder: Slice[];
};

const dayMs = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const SERIES_MIN = 7, SERIES_MAX = 30;

function slices(f: Facts, limit: number, otherName: string): Slice[] {
  const time = breakdown(f, 'agentTime', 'project', { limit });
  const chats = new Map(breakdown(f, 'chats', 'project').map((r) => [r.key, r.value]));
  const tokens = new Map(breakdown(f, 'tokensNoCache', 'project').map((r) => [r.key, r.value]));
  const cost = new Map(breakdown(f, 'cost', 'project').map((r) => [r.key, r]));
  const total = metricTotal(f, 'agentTime');
  return time.filter((r) => r.value > 0).map((r) => {
    const other = r.key === 'other';
    const members = other ? time.slice(0, -1).map((x) => x.key) : [];
    const pick = (m: Map<string, number>) => other ? [...m.entries()].filter(([k]) => !members.includes(k)).reduce((n, [, v]) => n + v, 0) : m.get(r.key) ?? 0;
    const c = other ? [...cost.values()].filter((x) => !members.includes(x.key)) : [cost.get(r.key)].filter(Boolean) as BreakdownRow[];
    const models = new Set(c.flatMap((x) => Object.keys(x.parts ?? {})));
    return {
      id: other ? null : r.key, name: other ? otherName : r.label, color: null, ms: r.value * MINUTE, chats: pick(chats),
      tokens: pick(tokens), cost: c.reduce((n, x) => n + x.value, 0), share: total ? r.value / total : 0,
      subscription: models.size > 0 && [...models].every((m) => isSubscription(m)) && c.reduce((n, x) => n + x.value, 0) === 0,
    };
  });
}

/**
 * Productivity and time per Canopy project (a chat belongs to the project whose folder it ran in) from usage facts. Active time is wall clock (activeMinutes); agent time is the
 * sum of chats. The previous stretch is the same number of days right before the range (null for 'all').
 * Chart series are per day: the range, widened to at least 7 and at most 30 days ending at the range end.
 */
export function factsProductivity(facts: Facts, range: UsageRange, now: number, projects: ProjectRef[], running: Set<string> = new Set()): FactsProductivity {
  const w = dataSetWindow(null, range, now);
  const custom = (from: string, to: string): DataSet => ({ id: '', name: '', range: 'custom', from, to });
  const measure = (f: Facts): FactsPeriod => {
    const ids = new Set([...f.rows.map((r) => r.session), ...Object.keys(f.sessions)]);
    ids.delete('_');
    return {
      activeMin: metricTotal(f, 'activeTime'), agentMin: metricTotal(f, 'agentTime'), chats: ids.size,
      finished: [...ids].filter((id) => !running.has(id)).length, agents: metricTotal(f, 'agentRuns'),
    };
  };
  const cur = filterFacts(facts, null, range, now);
  const days = Math.round((dayMs(w.to) - dayMs(w.from)) / 86_400_000) + 1;
  let prev: FactsPeriod | null = null;
  if (range !== 'all') {
    const shift = (key: string, n: number) => { const d = new Date(dayMs(key)); d.setDate(d.getDate() + n); return dayKey(d.getTime()); };
    prev = measure(filterFacts(facts, custom(shift(w.from, -days), shift(w.from, -1)), range, now));
  }
  let end = w.to;
  if (range === 'all') {
    const last = [...facts.rows.map((r) => r.day), ...Object.keys(facts.activeMinutes)].sort().pop();
    if (last && last < end) end = last;
  }
  const n = Math.min(SERIES_MAX, Math.max(SERIES_MIN, range === 'all' ? SERIES_MAX : days));
  const d0 = new Date(dayMs(end)); d0.setDate(d0.getDate() - (n - 1));
  const from = dayKey(d0.getTime());
  const ext = filterFacts(facts, custom(from, end), range, now);
  const perDay = (m: Metric): SeriesPoint[] => breakdown(ext, m, 'day', { from, to: end }).map((r) => ({ day: r.key, value: r.value }));
  const withFolder: Facts = { ...cur, rows: cur.rows.map((r) => ({ ...r, project: topicOf(r.folder) })) };
  const NONE = '\0none';
  const byId = new Map(projects.filter((p) => !p.archived).map((p) => [p.id, p]));
  const inProjects: Facts = { ...cur, rows: cur.rows.map((r) => ({ ...r, project: projectOf(r.host, r.folder, projects)?.id ?? NONE })) };
  const used = new Map(slices(inProjects, 0, '').map((s) => [s.id, s]));
  const empty = { ms: 0, chats: 0, tokens: 0, cost: 0, share: 0 };
  const byProject: Slice[] = [...byId.values()].map((p) => ({ ...empty, ...used.get(p.id), id: p.id, name: p.name, color: p.color }));
  const none = used.get(NONE);
  if (none) byProject.push({ ...none, id: null, name: 'No project', color: null });
  byProject.sort((a, b) => b.ms - a.ms);
  return {
    cur: measure(cur), prev,
    series: { active: perDay('activeTime'), agent: perDay('agentTime'), finished: perDay('chats'), agents: perDay('agentRuns') },
    byProject, byFolder: slices(withFolder, MAX_SLICES, 'Other folders'),
  };
}
