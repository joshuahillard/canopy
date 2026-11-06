// Usage facts: one fetch of GET /api/usage/facts (DASH-V2.md contract) plus every filter and aggregation the dashboard needs.
// Until the server ships the route, the facts are derived from /api/usage so the dashboard never breaks.
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { sharedPollStore } from '../api';
import { useProjects } from '../projects/projects';
import { projectOf, type ProjectRef } from './timeByProject';
import { estimatedCost } from '../numbers';
import { bucketStart, dayKey, fmtTokenCount, grainFor, rangeStart, type UsageRange } from './usageMath';
import type { UsageDay, UsageResponse } from './usageTypes';

export type FactRow = {
  day: string; hour: number; session: string; engine: string; host: string; model: string; folder: string; project: string;
  input: number; output: number; cacheWrite: number; cacheRead: number; cost: number; msgs: number;
};
export type FactSession = {
  title: string | null; project: string; folder: string; engine: string; host: string;
  started: string; last: string; agentMinutes: number; old: boolean;
  /** Agent minutes per local day, when known. Without it a chat's minutes are spread over its rows. */
  minutesByDay?: Record<string, number>;
};
export type FactTool = { day: string; session: string; tool: string; calls: number; errors: number };
export type FactAgent = { day: string; session: string; agent: string; ok: number; failed: number };
export type Facts = {
  generatedAt: number;
  historySince: string | null;
  rows: FactRow[];
  sessions: Record<string, FactSession>;
  /** Wall-clock active minutes per local day (union of active intervals across chats). */
  activeMinutes: Record<string, number>;
  tools: FactTool[];
  agents: FactAgent[];
  /** True when built from /api/usage: no token split, no hours, active minutes are summed per chat. */
  derived?: boolean;
  scanning?: boolean;
};

export const METRICS = [
  { id: 'tokens', label: 'Tokens, all kinds', unit: 'tokens' },
  { id: 'tokensNoCache', label: 'Tokens, input and output', unit: 'tokens' },
  { id: 'input', label: 'Input tokens', unit: 'tokens' },
  { id: 'output', label: 'Output tokens', unit: 'tokens' },
  { id: 'cacheWrite', label: 'Cache write tokens', unit: 'tokens' },
  { id: 'cacheRead', label: 'Cache read tokens', unit: 'tokens' },
  { id: 'cost', label: 'Estimated cost', unit: 'usd' },
  { id: 'activeTime', label: 'Active time (wall clock)', unit: 'minutes' },
  { id: 'agentTime', label: 'Agent time (sum of chats)', unit: 'minutes' },
  { id: 'chats', label: 'Chats', unit: 'count' },
  { id: 'messages', label: 'Messages', unit: 'count' },
  { id: 'toolCalls', label: 'Tool calls', unit: 'count' },
  { id: 'toolErrors', label: 'Tool errors', unit: 'count' },
  { id: 'agentRuns', label: 'Agent runs', unit: 'count' },
  { id: 'agentFailures', label: 'Agent failures', unit: 'count' },
] as const;
export type Metric = (typeof METRICS)[number]['id'];

export const BREAKDOWNS = [
  { id: 'none', label: 'Total' },
  { id: 'day', label: 'Day' },
  { id: 'hour', label: 'Hour of day' },
  { id: 'project', label: 'Project' },
  { id: 'model', label: 'Model' },
  { id: 'engine', label: 'Engine' },
  { id: 'machine', label: 'Machine' },
  { id: 'agent', label: 'Agent' },
  { id: 'tool', label: 'Tool' },
] as const;
export type Breakdown = (typeof BREAKDOWNS)[number]['id'];

/** Which tokens a token number counts, for labels next to every token figure. */
export const TOKEN_BASIS = {
  tokens: 'input, output, cache write and cache read',
  tokensNoCache: 'input and output, no cache',
  input: 'input only', output: 'output only', cacheWrite: 'cache writes only', cacheRead: 'cache reads only',
} as const;

export type Facet = 'project' | 'engine' | 'model' | 'host' | 'agent' | 'folder';

/** A saved, named filter. range 'custom' uses from/to (inclusive local days). Empty or missing lists mean any. */
export type DataSet = {
  id: string; name: string;
  range: UsageRange | 'custom'; from?: string; to?: string;
  project?: string[]; engine?: string[]; model?: string[]; host?: string[]; agent?: string[]; folder?: string[];
  /** Only chats started after Start fresh (historySince). */
  sinceFresh?: boolean;
};

export type ChartType = 'bars' | 'line' | 'stacked' | 'donut' | 'number';
/** A custom chart widget. dataSet null = the dashboard's own range. Widget id in the layout is `chart:<id>`. */
export type CustomChart = { id: string; title: string; dataSet: string | null; metric: Metric; by: Breakdown; type: ChartType };

export type BreakdownRow = { key: string; label: string; value: number; parts?: Record<string, number> };

/** Codex and GPT models run on a subscription: cost 0 means "subscription", not free. */
export function isSubscription(model: string, engine?: string): boolean {
  return engine === 'codex' || /^(gpt|o\d|codex)/i.test(model);
}

// ---- Loading ----

const MISSING_MS = 5 * 60_000;
let missingUntil = 0;

async function getJson(url: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  let body: unknown;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
  return { status: res.status, body };
}

async function loadFacts(): Promise<Facts> {
  if (Date.now() >= missingUntil) {
    try {
      const r = await getJson('api/usage/facts');
      if (r.status >= 200 && r.status < 300 && r.body) return r.body as Facts;
      if (r.status === 404) missingUntil = Date.now() + MISSING_MS;
    } catch { /* Fall back to /api/usage below. */ }
  }
  const r = await getJson('api/usage');
  if (r.status < 200 || r.status >= 300 || !r.body) throw new Error(`Usage: ${r.status}`);
  return factsFromUsage(r.body as UsageResponse);
}

const factsStore = sharedPollStore<Facts>('api/usage/facts', 30_000, loadFacts);

export const refreshFacts = (): Promise<void> => factsStore.refresh();

export function useFacts(): Facts | null {
  const facts = useSyncExternalStore(factsStore.subscribe, factsStore.getSnapshot);
  const scanning = facts?.scanning ?? false;
  useEffect(() => {
    if (!scanning) return;
    const t = setInterval(() => void factsStore.refresh(), 3000);
    return () => clearInterval(t);
  }, [scanning]);
  const { projects, local } = useProjects();
  return useMemo(() => facts && inCanopyProjects(facts, projects, local), [facts, projects, local]);
}

export const NO_PROJECT = 'No project';

/** Names every chat by the Canopy project whose folder it ran in, so each project widget, filter and chart lists Canopy's projects. */
export function inCanopyProjects(f: Facts, projects: ProjectRef[], local: string): Facts {
  const name = (host: string, folder: string) => projectOf(host || local, folder, projects)?.name ?? NO_PROJECT;
  return {
    ...f,
    rows: f.rows.map((r) => r.session === '_' ? r : { ...r, project: name(r.host, r.folder) }),
    sessions: Object.fromEntries(Object.entries(f.sessions).map(([id, s]) => [id, { ...s, project: name(s.host, s.folder) }])),
  };
}

// ---- Fallback from /api/usage ----

const UNKNOWN = 'Unknown';
const folderName = (folder: string) => {
  const parts = folder.split('\\').join('/').replace(/\/+$/, '').split('/').filter(Boolean);
  return parts[parts.length - 1] ?? UNKNOWN;
};

export function factsFromUsage(u: UsageResponse): Facts {
  const rows: FactRow[] = [];
  const sessions: Record<string, FactSession> = {};
  const activeMinutes: Record<string, number> = {};
  const tools: FactTool[] = [];
  const agents: FactAgent[] = [];
  const row = (day: string, session: string, over: Partial<FactRow>): FactRow => ({
    day, hour: -1, session, engine: '', host: '', model: 'unknown', folder: '', project: UNKNOWN,
    input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 0, msgs: 0, ...over,
  });
  for (const d of u.days) {
    const models = Object.keys(d.byModel);
    const only = models.length === 1 ? models[0] : 'unknown';
    activeMinutes[d.day] = d.activeMinutes;
    let tokens = 0, cost = 0;
    const sess = Object.entries(d.bySession ?? {});
    const stamp = `${d.day}T00:00:00`;
    for (const [id, v] of sess) {
      tokens += v.tokens; cost += v.cost;
      const project = v.folder ? folderName(v.folder) : UNKNOWN;
      rows.push(row(d.day, id, { engine: v.engine, model: only, folder: v.folder, project, input: v.tokens, cost: v.cost }));
      const s = sessions[id] ?? (sessions[id] = {
        title: null, project, folder: v.folder, engine: v.engine, host: '', started: stamp, last: stamp, agentMinutes: 0, old: false,
      });
      s.agentMinutes += v.minutes ?? 0;
      (s.minutesByDay ??= {})[d.day] = v.minutes ?? 0;
      if (v.old) s.old = true;
      if (stamp < s.started) s.started = stamp;
      if (stamp > s.last) s.last = stamp;
    }
    if (sess.length === 0) {
      for (const [model, m] of Object.entries(d.byModel)) rows.push(row(d.day, '_', { model, input: m.tokens, cost: m.cost, msgs: m.msgs }));
    } else {
      // Chats carry their own tokens and cost; whatever the per-model totals hold beyond that rides on one extra row so day totals match.
      const ms = Object.values(d.byModel);
      const input = Math.max(0, ms.reduce((n, m) => n + m.tokens, 0) - tokens);
      const rest = Math.max(0, ms.reduce((n, m) => n + m.cost, 0) - cost);
      const msgs = ms.reduce((n, m) => n + m.msgs, 0);
      if (input > 0 || rest > 1e-9 || msgs > 0) rows.push(row(d.day, '_', { model: only, input, cost: rest, msgs }));
    }
    for (const [tool, v] of Object.entries(d.tools ?? {})) tools.push({ day: d.day, session: '_', tool, calls: v.calls, errors: v.errors });
    for (const [agent, v] of Object.entries(d.agents ?? {})) agents.push({ day: d.day, session: '_', agent, ok: v.ok, failed: v.failed });
  }
  return { generatedAt: u.generatedAt, historySince: null, rows, sessions, activeMinutes, tools, agents, derived: true, scanning: u.scanning };
}

// ---- Windows and filters ----

const addDay = (key: string, n: number) => {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n).getTime());
};

/** Inclusive local-day window of a data set (or a plain range when set is null). */
export function dataSetWindow(set: DataSet | null, range: UsageRange, now: number, f?: Facts): { from: string; to: string } {
  if (set && set.range === 'custom' && (set.from || set.to)) {
    const a = set.from || set.to!, b = set.to || set.from!;
    return a <= b ? { from: a, to: b } : { from: b, to: a };
  }
  const r: UsageRange = set && set.range !== 'custom' ? set.range : range;
  const to = dayKey(now);
  if (r === 'all' && f) {
    // All time begins at the first day with data, not a century back.
    const first = [...f.rows.map(x => x.day), ...Object.keys(f.activeMinutes), ...f.tools.map(t => t.day), ...f.agents.map(a => a.day)].sort()[0];
    return { from: first && first < to ? first : to, to };
  }
  return { from: rangeStart(r, now), to };
}

const has = (list: string[] | undefined, v: string) => !list || list.length === 0 || list.includes(v);

/** Weight of rows when a chat's minutes are spread over them: messages, else tokens, else one each. */
const weigh = (rs: FactRow[]) => {
  const msgs = rs.reduce((n, r) => n + r.msgs, 0);
  const tokens = rs.reduce((n, r) => n + r.input + r.output + r.cacheWrite + r.cacheRead, 0);
  return (r: FactRow) => (msgs > 0 ? r.msgs / msgs : tokens > 0 ? (r.input + r.output + r.cacheWrite + r.cacheRead) / tokens : 1 / rs.length);
};

/** Each chat row's share of its chat's agent minutes: the day's minutes when known, else the chat's total, spread by weight
 * over the rows `keep` passes. */
function rowMinutes(f: Facts, keep: (r: FactRow) => boolean = () => true): Map<FactRow, number> {
  const out = new Map<FactRow, number>();
  const bySession = new Map<string, FactRow[]>();
  for (const r of f.rows) if (r.session !== '_' && keep(r)) (bySession.get(r.session) ?? bySession.set(r.session, []).get(r.session)!).push(r);
  for (const [id, rs] of bySession) {
    const s = f.sessions[id];
    if (!s) continue;
    const days = new Map<string, FactRow[]>();
    if (s.minutesByDay) for (const r of rs) (days.get(r.day) ?? days.set(r.day, []).get(r.day)!).push(r);
    const groups = s.minutesByDay ? [...days].map(([d, g]) => [s.minutesByDay![d] ?? 0, g] as const) : [[s.agentMinutes, rs] as const];
    for (const [minutes, g] of groups) { const w = weigh(g); for (const r of g) out.set(r, minutes * w(r)); }
  }
  return out;
}
const some = (list: string[] | undefined) => !!list && list.length > 0;

/** Facts cut to the window and filters. With set null, cuts to `range`. */
export function filterFacts(f: Facts, set: DataSet | null, range: UsageRange, now: number): Facts {
  const w = dataSetWindow(set, range, now);
  const inWin = (day: string) => day >= w.from && day <= w.to;
  const s: DataSet = set ?? { id: '', name: '', range };
  const sessionOk = (id: string) => {
    const x = f.sessions[id];
    if (s.sinceFresh && x?.old) return false;
    return !x || (has(s.project, x.project) && has(s.engine, x.engine) && has(s.host, x.host) && has(s.folder, x.folder));
  };
  const sessionLevel = some(s.project) || some(s.engine) || some(s.host) || some(s.folder) || some(s.model) || some(s.agent) || !!s.sinceFresh;

  const rows = f.rows.filter(r => inWin(r.day) && has(s.project, r.project) && has(s.engine, r.engine) && has(s.host, r.host)
    && has(s.model, r.model) && has(s.folder, r.folder) && sessionOk(r.session));

  let keep = new Set(rows.map(r => r.session));
  if (!some(s.model)) {
    for (const t of f.tools) if (inWin(t.day) && t.session !== '_' && sessionOk(t.session)) keep.add(t.session);
    for (const a of f.agents) if (inWin(a.day) && a.session !== '_' && sessionOk(a.session)) keep.add(a.session);
  }
  let agentsOut = f.agents.filter(a => inWin(a.day) && has(s.agent, a.agent));
  if (some(s.agent)) {
    const withAgent = new Set(agentsOut.map(a => a.session));
    keep = new Set([...keep].filter(id => withAgent.has(id)));
  }
  const survives = (id: string) => (id === '_' ? !sessionLevel : keep.has(id));
  agentsOut = agentsOut.filter(a => survives(a.session));
  const toolsOut = f.tools.filter(t => inWin(t.day) && survives(t.session));
  const rowsOut = rows.filter(r => (r.session === '_' ? !some(s.agent) : keep.has(r.session)));
  // Agent minutes count only the days (and models) the window and filters keep, never a chat's whole history.
  const rm = rowMinutes(f);
  const byDay = new Map<string, Record<string, number>>();
  for (const r of rowsOut) {
    const m = rm.get(r);
    if (m === undefined) continue;
    const days = byDay.get(r.session) ?? byDay.set(r.session, {}).get(r.session)!;
    days[r.day] = (days[r.day] ?? 0) + m;
  }
  const sessions: Record<string, FactSession> = {};
  for (const id of keep) {
    const x = f.sessions[id];
    if (!x) continue;
    const minutesByDay = byDay.get(id) ?? {};
    sessions[id] = { ...x, agentMinutes: sum(Object.values(minutesByDay), m => m), minutesByDay };
  }
  // Wall-clock active time is one union over every chat. With chat filters on, a day counts at most the kept chats' agent minutes.
  const activeMinutes: Record<string, number> = {};
  for (const [d, m] of Object.entries(f.activeMinutes)) {
    if (!inWin(d)) continue;
    activeMinutes[d] = sessionLevel ? Math.min(m, sum(Object.values(sessions), x => x.minutesByDay?.[d] ?? 0)) : m;
  }
  return { ...f, rows: rowsOut, sessions, activeMinutes, tools: toolsOut, agents: agentsOut };
}

// ---- Totals ----

/** Agent minutes per local day, summed over the chats a filtered facts object keeps. Never bucketed into weeks. */
export function agentMinutesByDay(f: Facts): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of Object.values(f.sessions)) for (const [d, m] of Object.entries(s.minutesByDay ?? {})) out[d] = (out[d] ?? 0) + m;
  return out;
}

const sum = <T,>(xs: T[], fn: (x: T) => number) => xs.reduce((n, x) => n + fn(x), 0);
const agentMinutesOf = (f: Facts, id: string) => f.sessions[id]?.agentMinutes ?? 0;
const tokenOf = (r: FactRow, m: Metric): number => {
  switch (m) {
    case 'tokens': return r.input + r.output + r.cacheWrite + r.cacheRead;
    case 'tokensNoCache': return r.input + r.output;
    case 'input': return r.input;
    case 'output': return r.output;
    case 'cacheWrite': return r.cacheWrite;
    case 'cacheRead': return r.cacheRead;
    case 'cost': return r.cost;
    case 'messages': return r.msgs;
    default: return 0;
  }
};

export function metricTotal(f: Facts, m: Metric): number {
  switch (m) {
    case 'activeTime': return sum(Object.values(f.activeMinutes), x => x);
    case 'agentTime': return sum([...new Set(f.rows.map(r => r.session))].filter(id => id !== '_'), id => agentMinutesOf(f, id));
    case 'chats': return new Set([...f.rows.map(r => r.session), ...Object.keys(f.sessions)].filter(id => id !== '_')).size;
    case 'toolCalls': return sum(f.tools, t => t.calls);
    case 'toolErrors': return sum(f.tools, t => t.errors);
    case 'agentRuns': return sum(f.agents, a => a.ok + a.failed);
    case 'agentFailures': return sum(f.agents, a => a.failed);
    default: return sum(f.rows, r => tokenOf(r, m));
  }
}

// ---- Breakdowns ----

const ROW_BASED: Metric[] = ['tokens', 'tokensNoCache', 'input', 'output', 'cacheWrite', 'cacheRead', 'cost', 'messages', 'chats', 'agentTime'];
const TOOL_METRICS: Metric[] = ['toolCalls', 'toolErrors'];
const AGENT_METRICS: Metric[] = ['agentRuns', 'agentFailures'];

export function isAllowed(m: Metric, by: Breakdown): boolean {
  if (by === 'none' || by === 'day') return true;
  if (m === 'activeTime') return false;
  if (ROW_BASED.includes(m)) return by === 'hour' || by === 'project' || by === 'model' || by === 'engine' || by === 'machine';
  if (TOOL_METRICS.includes(m)) return by === 'tool' || by === 'engine' || by === 'machine' || by === 'project';
  if (AGENT_METRICS.includes(m)) return by === 'agent' || by === 'engine' || by === 'machine' || by === 'project';
  return false;
}

type Contribution = { key: string; label: string; value: number; part?: string };
const KINDS = ['input', 'output', 'cacheWrite', 'cacheRead'] as const;

function rowKey(r: FactRow, by: Breakdown): [string, string] {
  switch (by) {
    case 'day': return [r.day, r.day];
    case 'hour': return [String(r.hour), `${r.hour}:00`];
    case 'project': return [r.project || UNKNOWN, r.project || UNKNOWN];
    case 'model': return [r.model || UNKNOWN, r.model || UNKNOWN];
    case 'engine': return [r.engine || UNKNOWN, r.engine || UNKNOWN];
    case 'machine': return [r.host || UNKNOWN, r.host || UNKNOWN];
    default: return ['all', 'Total'];
  }
}

function sessionKey(f: Facts, id: string, day: string, by: Breakdown): [string, string] {
  const s = f.sessions[id];
  switch (by) {
    case 'day': return [day, day];
    case 'project': return [s?.project || UNKNOWN, s?.project || UNKNOWN];
    case 'engine': return [s?.engine || UNKNOWN, s?.engine || UNKNOWN];
    case 'machine': return [s?.host || UNKNOWN, s?.host || UNKNOWN];
    default: return ['all', 'Total'];
  }
}

function contributions(f: Facts, m: Metric, by: Breakdown): Contribution[] {
  const out: Contribution[] = [];
  if (m === 'agentTime') {
    for (const [r, value] of rowMinutes(f, (r) => !(by === 'hour' && r.hour < 0))) {
      const [key, label] = rowKey(r, by);
      out.push({ key, label, value, part: r.model });
    }
    return out;
  }
  if (ROW_BASED.includes(m)) {
    for (const r of f.rows) {
      if (by === 'hour' && r.hour < 0) continue;
      const [key, label] = rowKey(r, by);
      if (m === 'tokens') for (const k of KINDS) out.push({ key, label, value: r[k], part: k });
      else if (m === 'tokensNoCache') { out.push({ key, label, value: r.input, part: 'input' }); out.push({ key, label, value: r.output, part: 'output' }); }
      else out.push({ key, label, value: tokenOf(r, m), part: r.model });
    }
    return out;
  }
  if (TOOL_METRICS.includes(m) || AGENT_METRICS.includes(m)) {
    const items = TOOL_METRICS.includes(m)
      ? f.tools.map(t => ({ day: t.day, session: t.session, name: t.tool, value: m === 'toolCalls' ? t.calls : t.errors }))
      : f.agents.map(a => ({ day: a.day, session: a.session, name: a.agent, value: m === 'agentRuns' ? a.ok + a.failed : a.failed }));
    for (const it of items) {
      const [key, label] = by === 'tool' || by === 'agent' ? [it.name, it.name] : sessionKey(f, it.session, it.day, by);
      out.push({ key, label, value: it.value });
    }
    return out;
  }
  if (m === 'activeTime') for (const [d, v] of Object.entries(f.activeMinutes)) out.push({ key: d, label: d, value: v });
  return out;
}

/** Long spans read as weeks (up to 2 years) or months instead of hundreds of thin day bars. Rows are keyed by the first day of the bucket. */
export function bucketDayRows(rows: BreakdownRow[]): BreakdownRow[] {
  const grain = grainFor(rows.length);
  if (grain === 'day') return rows;
  const out = new Map<string, BreakdownRow>();
  for (const r of rows) {
    const key = bucketStart(r.key, grain);
    const b = out.get(key) ?? { key, label: grain === 'month' ? key.slice(0, 7) : `Week of ${key}`, value: 0 };
    b.value += r.value;
    for (const [k, v] of Object.entries(r.parts ?? {})) { b.parts ??= {}; b.parts[k] = (b.parts[k] ?? 0) + v; }
    out.set(key, b);
  }
  return [...out.values()];
}

export function breakdown(f: Facts, m: Metric, by: Breakdown, opts: { from?: string; to?: string; limit?: number } = {}): BreakdownRow[] {
  if (by === 'none') return [{ key: 'all', label: 'Total', value: metricTotal(f, m) }];
  if (!isAllowed(m, by)) return [];
  const groups = new Map<string, BreakdownRow>();
  const get = (key: string, label: string) => {
    let g = groups.get(key);
    if (!g) groups.set(key, g = { key, label, value: 0 });
    return g;
  };
  if (m === 'chats') {
    const sets = new Map<string, Set<string>>();
    for (const r of f.rows) {
      if (r.session === '_' || (by === 'hour' && r.hour < 0)) continue;
      const [key, label] = rowKey(r, by);
      get(key, label);
      const set = sets.get(key) ?? new Set<string>();
      set.add(r.session);
      sets.set(key, set);
    }
    for (const [k, set] of sets) groups.get(k)!.value = set.size;
  } else {
    for (const c of contributions(f, m, by)) {
      const g = get(c.key, c.label);
      g.value += c.value;
      if (c.part) { g.parts ??= {}; g.parts[c.part] = (g.parts[c.part] ?? 0) + c.value; }
    }
  }
  if (by === 'day') {
    const days: string[] = [];
    if (opts.from && opts.to) for (let d = opts.from; d <= opts.to; d = addDay(d, 1)) days.push(d);
    else days.push(...[...groups.keys()].sort());
    return bucketDayRows(days.map(d => groups.get(d) ?? { key: d, label: d, value: 0 }));
  }
  if (by === 'hour') return Array.from({ length: 24 }, (_, h) => groups.get(String(h)) ?? { key: String(h), label: `${h}:00`, value: 0 });
  let rows = [...groups.values()].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  const limit = opts.limit;
  if (limit && rows.length > limit) {
    const rest = rows.slice(limit);
    const other: BreakdownRow = { key: 'other', label: 'Other', value: sum(rest, r => r.value) };
    for (const r of rest) for (const [k, v] of Object.entries(r.parts ?? {})) { other.parts ??= {}; other.parts[k] = (other.parts[k] ?? 0) + v; }
    rows = [...rows.slice(0, limit), other];
  }
  return rows;
}

// ---- Back to the /api/usage shape ----

/** The facts shaped like /api/usage, so existing widgets can show a filtered data set. Day tokens count input, output and cache writes
 * (everything but cache reads), as /api/usage does; cache reads go to `cache` per model with what they saved. */
export function usageFromFacts(f: Facts): UsageResponse {
  const dayKeys = new Set<string>([...f.rows.map(r => r.day), ...Object.keys(f.activeMinutes), ...f.tools.map(t => t.day), ...f.agents.map(a => a.day)]);
  const rm = rowMinutes(f);
  const days: UsageDay[] = [...dayKeys].sort().map(day => {
    const rows = f.rows.filter(r => r.day === day);
    const d: UsageDay = { day, byModel: {}, byFolder: {}, agents: {}, activeMinutes: f.activeMinutes[day] ?? 0, bySession: {}, tools: {}, cache: {} };
    for (const r of rows) {
      const tokens = r.input + r.output + r.cacheWrite;
      const bm = d.byModel[r.model] ?? (d.byModel[r.model] = { tokens: 0, cost: 0, msgs: 0 });
      bm.tokens += tokens; bm.cost += r.cost; bm.msgs += r.msgs;
      if (r.folder) {
        const bf = d.byFolder[r.folder] ?? (d.byFolder[r.folder] = { tokens: 0, cost: 0 });
        bf.tokens += tokens; bf.cost += r.cost;
      }
      if (r.cacheRead) {
        const c = d.cache![r.model] ?? (d.cache![r.model] = { reads: 0, saved: 0 });
        c.reads += r.cacheRead;
        if (r.model.startsWith('claude')) c.saved += estimatedCost(r.model, { input: r.cacheRead }) - estimatedCost(r.model, { cacheRead: r.cacheRead });
      }
    }
    // A chat's agent minutes for the day are spread over that day's hours by message count.
    const hours = Array<number>(24).fill(0);
    let anyHour = false;
    for (const id of new Set(rows.map(r => r.session))) {
      if (id === '_') continue;
      const dayRows = rows.filter(r => r.session === id);
      const minutes = sum(dayRows, r => rm.get(r) ?? 0);
      const s = f.sessions[id];
      d.bySession![id] = {
        tokens: sum(dayRows, r => r.input + r.output + r.cacheWrite), cost: sum(dayRows, r => r.cost), minutes,
        engine: (s?.engine || dayRows[0].engine) === 'codex' ? 'codex' : 'claude', folder: s?.folder ?? dayRows[0].folder,
        ...(s?.old ? { old: true } : {}),
      };
      const hr = dayRows.filter(r => r.hour >= 0);
      if (hr.length) {
        anyHour = true;
        const wsum = sum(hr, r => r.msgs);
        for (const r of hr) hours[r.hour] += minutes * (wsum > 0 ? r.msgs / wsum : 1 / hr.length);
      }
    }
    if (anyHour) d.hours = hours;
    for (const a of f.agents) if (a.day === day) {
      const x = d.agents[a.agent] ?? (d.agents[a.agent] = { ok: 0, failed: 0 });
      x.ok += a.ok; x.failed += a.failed;
    }
    for (const t of f.tools) if (t.day === day) {
      const x = d.tools![t.tool] ?? (d.tools![t.tool] = { calls: 0, errors: 0 });
      x.calls += t.calls; x.errors += t.errors;
    }
    return d;
  });
  return { generatedAt: f.generatedAt, scanning: f.scanning ?? false, sources: [], days };
}

/** Distinct values for each filter, sorted, for the data set editor. */
export function facetValues(f: Facts): Record<Facet, string[]> {
  const sets: Record<Facet, Set<string>> = { project: new Set(), engine: new Set(), model: new Set(), host: new Set(), agent: new Set(), folder: new Set() };
  for (const r of f.rows) { sets.project.add(r.project); sets.engine.add(r.engine); sets.model.add(r.model); sets.host.add(r.host); sets.folder.add(r.folder); }
  for (const s of Object.values(f.sessions)) { sets.project.add(s.project); sets.engine.add(s.engine); sets.host.add(s.host); sets.folder.add(s.folder); }
  for (const a of f.agents) sets.agent.add(a.agent);
  const out = {} as Record<Facet, string[]>;
  for (const k of Object.keys(sets) as Facet[]) out[k] = [...sets[k]].filter(Boolean).sort((a, b) => a.localeCompare(b));
  return out;
}

// ---- Formatting ----

export function formatMetric(m: Metric, v: number): string {
  const unit = METRICS.find(x => x.id === m)!.unit;
  if (unit === 'usd') return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (unit === 'minutes') {
    const n = Math.round(v);
    return n < 60 ? `${n} min` : `${Math.floor(n / 60)} h ${String(n % 60).padStart(2, '0')} min`;
  }
  if (unit === 'tokens') return fmtTokenCount(v);
  return Math.round(v).toLocaleString('en-US');
}
