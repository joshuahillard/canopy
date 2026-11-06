import { DEFAULT_RANGE, DEFAULT_SIZE, WIDGET_IDS, rangesOf, type DashboardItem, type ItemId, type TileTimeRange, type WidgetId, type WidgetSize } from './types';
import type { Breakdown, ChartType, CustomChart, DataSet, Metric } from './facts';

// v2: widget set changed with the Home redesign; old layouts are dropped.
export const STORAGE_KEY = 'canopy.dashboard.v2';
export const LAYOUTS_KEY = 'canopy.dashboard.layouts.v1';
export const SETS_KEY = 'canopy.dashboard.sets.v1';
export const MAX_SETS = 30;

type Spec = [WidgetId, WidgetSize?, TileTimeRange?];

const item = (id: WidgetId, size?: WidgetSize, range?: TileTimeRange, hidden = false): DashboardItem =>
  ({ id, size: size ?? DEFAULT_SIZE[id], hidden, range: range ?? DEFAULT_RANGE[id] ?? 'today' });

/** Listed widgets in order, every other widget hidden after them. */
function preset(specs: Spec[]): DashboardItem[] {
  const shown = specs.map(([id, size, range]) => item(id, size, range));
  const ids = new Set(specs.map(s => s[0]));
  return [...shown, ...WIDGET_IDS.filter(id => !ids.has(id)).map(id => item(id, undefined, undefined, true))];
}

// Productivity first, usage beneath it; each group opens with its square tile graphs.
export const PRESETS: Record<string, () => DashboardItem[]> = {
  // Every widget except cost. Cost has its own layout.
  Overview: () => preset([
    ['repoGraphs', 3], ['hours', 2], ['agentTime', 2], ['productivity', 3], ['timeByProject', 3],
    ['today', 2], ['recent', 2], ['agentsWorking', 1], ['waitingOnYou', 1], ['stats', 3],
    ['usageGraph', 3], ['tokensToday', 2], ['models', 2], ['tools', 2], ['folders', 2],
    ['agentOutcomes', 2], ['cloudAgents', 2], ['liveStrip', 3], ['activity', 3],
  ]),
  Cost: () => preset([
    ['costToday', 2, 'days30'], ['month', 2], ['costByDay', 3, 'days30'], ['costByProject', 2, 'days30'],
    ['topChats', 2, 'days30'], ['cache', 2, 'days30'], ['models', 2, 'days30'],
  ]),
  Usage: () => preset([
    ['hours', 2, 'days90'], ['agentTime', 2, 'days30'],
    ['productivity', 3, 'days30'], ['timeByProject', 3, 'days30'],
    ['usageGraph', 3],
    ['tokensToday', 2, 'days30'], ['models', 2, 'days90'],
    ['folders', 2, 'days90'], ['tools', 2, 'days90'],
  ]),
  Live: () => preset([
    ['agentsWorking', 1], ['waitingOnYou', 1], ['today', 2],
    ['recent', 2], ['stats', 2],
    ['costToday', 2], ['tokensToday', 2], ['cloudAgents', 2],
    ['liveStrip', 3], ['activity', 3],
  ]),
  'Repos and agents': () => preset([
    ['repoGraphs', 3],
    ['agentTime', 2, 'days30'], ['agentOutcomes', 2, 'days90'],
    ['cloudAgents', 2], ['folders', 2, 'days90'], ['models', 2, 'days30'],
    ['tools', 3, 'days30'],
  ]),
};
export const DEFAULT_PRESET = 'Overview';
/** Preset names that no longer exist. A saved layout with one of these names keeps its items under "<name> (mine)". */
export const LEGACY_PRESETS = ['Everything'];
const OLD_OVERVIEW = 'costToday,tokensToday,liveStrip,usageGraph,costByDay,models,recent,today';
const OLD_EVERYTHING = 'productivity,timeByProject,costToday,tokensToday,liveStrip,usageGraph,costByDay,models,month,cache,topChats,tools,recent,today,agentOutcomes,folders,hours,agentTime,repoGraphs';
/** Preset orders before productivity moved above usage. A working copy in one of these orders was never arranged by hand. */
const OLD_ORDERS: Record<string, string> = {
  'usageGraph,tokensToday,models,timeByProject,liveStrip,productivity,agentTime,hours,tools,folders,agentOutcomes,recent,today,agentsWorking,waitingOnYou,activity,stats,repoGraphs': 'Overview',
  'productivity,timeByProject,tokensToday,agentTime,usageGraph,models,folders,tools,hours': 'Usage',
  'agentsWorking,waitingOnYou,costToday,tokensToday,stats,liveStrip,activity,recent,today': 'Live',
  'repoGraphs,agentOutcomes,folders,agentTime,models,tools': 'Repos and agents',
  [OLD_OVERVIEW]: DEFAULT_PRESET,
  [OLD_EVERYTHING]: DEFAULT_PRESET,
};
const nameTaken = (name: string) => Boolean(PRESETS[name]) || LEGACY_PRESETS.includes(name);

export function defaultLayout(): DashboardItem[] {
  return PRESETS[DEFAULT_PRESET]();
}

const isSize = (n: unknown): n is WidgetSize => n === 1 || n === 2 || n === 3;
const isWidgetId = (id: unknown): id is WidgetId => typeof id === 'string' && (WIDGET_IDS as readonly string[]).includes(id);
const isChartRef = (id: unknown): id is `chart:${string}` => typeof id === 'string' && id.startsWith('chart:') && id.length > 6;

/** Keeps a saved layout valid. Chart items survive only when their chart id is in `chartIds`. */
export function normalize(raw: unknown, chartIds: ReadonlySet<string> = new Set()): DashboardItem[] {
  const base = defaultLayout();
  const items = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? (raw as { items?: unknown }).items : null;
  if (!Array.isArray(items)) return base;
  const byId = new Map<ItemId, DashboardItem>();
  for (const row of items) {
    if (!row || typeof row !== 'object') continue;
    const { id, size, hidden, range, tall, dataSet, showCost } = row as Record<string, unknown>;
    const known = isWidgetId(id) || (isChartRef(id) && chartIds.has(id.slice(6)));
    if (!known || byId.has(id as ItemId)) continue;
    const key = id as ItemId;
    const ranges = rangesOf(key);
    byId.set(key, {
      id: key,
      size: isSize(size) ? size : isWidgetId(key) ? DEFAULT_SIZE[key] : 2,
      hidden: hidden === true,
      ...(tall === true ? { tall: true } : {}),
      ...(typeof showCost === 'boolean' ? { showCost } : {}),
      ...(typeof dataSet === 'string' && dataSet && dataSet.length <= 80 ? { dataSet } : {}),
      range: ranges?.includes(range as TileTimeRange) ? range as TileTimeRange : isWidgetId(key) ? DEFAULT_RANGE[key] ?? 'today' : 'days30',
    });
  }
  // Saved order first, then any widget added since the layout was saved.
  return [...byId.values(), ...base.filter((d) => !byId.has(d.id))];
}

// Data sets and custom charts.
const RANGE_IDS = ['today', 'days7', 'days30', 'days90', 'year', 'all', 'custom'];
const METRIC_IDS: readonly Metric[] = ['tokens', 'tokensNoCache', 'input', 'output', 'cacheWrite', 'cacheRead', 'cost', 'activeTime', 'agentTime', 'chats', 'messages', 'toolCalls', 'toolErrors', 'agentRuns', 'agentFailures'];
const BREAKDOWN_IDS: readonly Breakdown[] = ['none', 'day', 'hour', 'project', 'model', 'engine', 'machine', 'agent', 'tool'];
const CHART_TYPES: readonly ChartType[] = ['bars', 'line', 'stacked', 'donut', 'number'];
const FACETS = ['project', 'engine', 'model', 'host', 'agent', 'folder'] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export type DashboardSets = { dataSets: DataSet[]; charts: CustomChart[] };

function cleanSet(row: unknown): DataSet | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const id = str(r.id, 80), name = str(r.name, 60);
  if (!id || !name || typeof r.range !== 'string' || !RANGE_IDS.includes(r.range)) return null;
  const out: DataSet = { id, name, range: r.range as DataSet['range'] };
  if (out.range === 'custom') {
    if (typeof r.from === 'string' && DAY.test(r.from)) out.from = r.from;
    if (typeof r.to === 'string' && DAY.test(r.to)) out.to = r.to;
  }
  for (const f of FACETS) {
    const list = r[f];
    if (!Array.isArray(list)) continue;
    const clean = [...new Set(list.map(v => str(v, 200)).filter((v): v is string => v !== null))].slice(0, 100);
    if (clean.length) out[f] = clean;
  }
  if (r.sinceFresh === true) out.sinceFresh = true;
  return out;
}

function cleanChart(row: unknown, setIds: ReadonlySet<string>): CustomChart | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const id = str(r.id, 80), title = str(r.title, 80);
  if (!id || !title) return null;
  if (!METRIC_IDS.includes(r.metric as Metric) || !BREAKDOWN_IDS.includes(r.by as Breakdown) || !CHART_TYPES.includes(r.type as ChartType)) return null;
  return {
    id, title, metric: r.metric as Metric, by: r.by as Breakdown, type: r.type as ChartType,
    dataSet: typeof r.dataSet === 'string' && setIds.has(r.dataSet) ? r.dataSet : null,
  };
}

/** Drops bad fields and rows, keeps unique ids, at most MAX_SETS of each. */
export function normalizeSets(raw: unknown): DashboardSets {
  const obj = raw && typeof raw === 'object' ? raw as { dataSets?: unknown; charts?: unknown } : {};
  const uniq = <T extends { id: string }>(rows: (T | null)[]) => {
    const seen = new Set<string>();
    return rows.filter((x): x is T => x !== null && !seen.has(x.id) && !!seen.add(x.id)).slice(0, MAX_SETS);
  };
  const dataSets = uniq(Array.isArray(obj.dataSets) ? obj.dataSets.map(cleanSet) : []);
  const ids = new Set(dataSets.map(s => s.id));
  const charts = uniq(Array.isArray(obj.charts) ? obj.charts.map(c => cleanChart(c, ids)) : []);
  return { dataSets, charts };
}

export function loadSets(): DashboardSets {
  try {
    return normalizeSets(JSON.parse(localStorage.getItem(SETS_KEY) ?? 'null'));
  } catch {
    return { dataSets: [], charts: [] };
  }
}

export function storeSets(sets: DashboardSets) {
  try {
    localStorage.setItem(SETS_KEY, JSON.stringify(sets));
  } catch { /* quota */ }
}

const storedChartIds = () => new Set(loadSets().charts.map(c => c.id));

/** `work` holds each preset's edited copy from when the user last switched away from it. */
export type SavedLayouts = { active: string; saved: Record<string, DashboardItem[]>; work?: Record<string, DashboardItem[]> };

export function loadSaved(chartIds: ReadonlySet<string> = storedChartIds()): SavedLayouts {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUTS_KEY) ?? 'null') as Partial<SavedLayouts> | null;
    const saved: Record<string, DashboardItem[]> = {};
    const renamed: Record<string, string> = {};
    // A saved layout whose name a preset uses, now or in an older version (for example "Everything"), keeps its items under "<name> (mine)".
    for (const [name, items] of Object.entries(raw?.saved ?? {})) {
      let key = name;
      for (let i = 1; nameTaken(key) || saved[key] || raw?.saved?.[key] && key !== name; i++) key = i === 1 ? `${name} (mine)` : `${name} (mine ${i})`;
      if (key !== name) renamed[name] = key;
      saved[key] = normalize(items, chartIds);
    }
    const wanted = typeof raw?.active === 'string' ? renamed[raw.active] ?? raw.active : '';
    const active = PRESETS[wanted] || saved[wanted] ? wanted : DEFAULT_PRESET;
    const work: Record<string, DashboardItem[]> = {};
    for (const [name, items] of Object.entries(raw?.work ?? {})) if (PRESETS[name]) work[name] = normalize(items, chartIds);
    return { active, saved, work };
  } catch {
    return { active: DEFAULT_PRESET, saved: {} };
  }
}

/** Edits to a custom layout save into it; preset edits stay in the working layout until saved as a new one. Same content is no edit. */
export function saveIntoActive(l: SavedLayouts, items: DashboardItem[]): SavedLayouts {
  const cur = l.saved[l.active];
  return cur && JSON.stringify(cur) !== JSON.stringify(items) ? { ...l, saved: { ...l.saved, [l.active]: items } } : l;
}

export function loadLayout(): DashboardItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultLayout();
    const chartIds = storedChartIds();
    const parsed = JSON.parse(raw);
    const items = normalize(parsed, chartIds);
    const stored = new Set((Array.isArray(parsed) ? parsed : parsed?.items ?? []).map((r: { id?: unknown }) => r?.id));
    // A working copy still holding an old preset order moves to that preset's current order, unless it is the active layout the user saved.
    // Any other order was set by hand and is kept.
    const old = OLD_ORDERS[items.filter(d => !d.hidden && stored.has(d.id)).map(d => d.id).join()];
    if (!old) return items;
    const { active, saved } = loadSaved(chartIds);
    if (saved[active]) return items;
    // Only the order and what shows come from the new preset; each widget keeps its size, range, tall and data set.
    const mine = new Map(items.map(i => [i.id, i]));
    const fresh = PRESETS[old]();
    return [...fresh.map(f => ({ ...(mine.get(f.id) ?? f), hidden: f.hidden })), ...items.filter(i => !fresh.some(f => f.id === i.id))];
  } catch {
    return defaultLayout();
  }
}

export function saveLayout(items: DashboardItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, items }));
  } catch { /* quota */ }
}

export function storeSaved(layouts: SavedLayouts) {
  try {
    localStorage.setItem(LAYOUTS_KEY, JSON.stringify(layouts));
  } catch { /* quota */ }
}
