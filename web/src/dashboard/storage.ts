import { DEFAULT_RANGE, DEFAULT_SIZE, WIDGET_IDS, WIDGET_RANGES, type DashboardItem, type TileTimeRange, type WidgetId, type WidgetSize } from './types';

// v2: widget set changed with the Home redesign; old layouts are dropped.
export const STORAGE_KEY = 'canopy.dashboard.v2';
export const LAYOUTS_KEY = 'canopy.dashboard.layouts.v1';

type Spec = [WidgetId, WidgetSize?, TileTimeRange?];

const item = (id: WidgetId, size?: WidgetSize, range?: TileTimeRange, hidden = false): DashboardItem =>
  ({ id, size: size ?? DEFAULT_SIZE[id], hidden, range: range ?? DEFAULT_RANGE[id] ?? 'today' });

/** Listed widgets in order, every other widget hidden after them. */
function preset(specs: Spec[]): DashboardItem[] {
  const shown = specs.map(([id, size, range]) => item(id, size, range));
  const ids = new Set(specs.map(s => s[0]));
  return [...shown, ...WIDGET_IDS.filter(id => !ids.has(id)).map(id => item(id, undefined, undefined, true))];
}

export const PRESETS: Record<string, () => DashboardItem[]> = {
  // A glance view that fits one 1600 by 900 screen: the headline says who works and what waits; then cost, tokens and the year.
  Overview: () => preset([
    ['productivity'], ['timeByProject'],
    ['costToday', 2], ['tokensToday', 2],
    ['liveStrip'], ['usageGraph'],
  ]),
  Everything: () => preset([
    ['productivity'], ['timeByProject'],
    ['costToday', 2], ['tokensToday', 2],
    ['liveStrip'], ['usageGraph'],
    ['costByDay'], ['models'],
    ['month'], ['cache'],
    ['topChats'], ['tools'],
    ['recent'], ['today'],
    ['agentOutcomes'], ['folders'],
    ['hours'], ['agentTime', 2],
    ['repoGraphs'],
  ]),
  Usage: () => preset([
    ['productivity', 3, 'days30'], ['timeByProject', 3, 'days30'],
    ['costToday', 1, 'days30'], ['tokensToday', 1, 'days30'], ['agentTime', 2, 'days30'],
    ['usageGraph'],
    ['month'], ['topChats', 2, 'days30'],
    ['costByDay', 3, 'days90'],
    ['models', 2, 'days90'], ['folders', 2, 'days90'],
    ['cache', 2, 'days90'], ['tools', 2, 'days90'],
    ['hours', 3, 'days90'],
  ]),
  Live: () => preset([
    ['agentsWorking'], ['waitingOnYou'], ['costToday'], ['tokensToday'],
    ['liveStrip'], ['activity'],
    ['recent'], ['today'], ['stats'],
  ]),
  'Repos and agents': () => preset([
    ['repoGraphs'],
    ['agentOutcomes', 2, 'days90'], ['folders', 2, 'days90'],
    ['agentTime', 2, 'days30'], ['models', 2, 'days30'],
    ['tools', 2, 'days30'],
  ]),
};
export const DEFAULT_PRESET = 'Overview';
const OLD_OVERVIEW = 'costToday,tokensToday,liveStrip,usageGraph,costByDay,models,recent,today';

export function defaultLayout(): DashboardItem[] {
  return PRESETS[DEFAULT_PRESET]();
}

const isSize = (n: unknown): n is WidgetSize => n === 1 || n === 2 || n === 3;
const isId = (id: unknown): id is WidgetId => typeof id === 'string' && (WIDGET_IDS as readonly string[]).includes(id);

export function normalize(raw: unknown): DashboardItem[] {
  const base = defaultLayout();
  const items = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? (raw as { items?: unknown }).items : null;
  if (!Array.isArray(items)) return base;
  const byId = new Map<WidgetId, DashboardItem>();
  for (const row of items) {
    if (!row || typeof row !== 'object') continue;
    const { id, size, hidden, range, tall } = row as Record<string, unknown>;
    if (!isId(id) || byId.has(id)) continue;
    const ranges = WIDGET_RANGES[id];
    byId.set(id, {
      id,
      size: isSize(size) ? size : DEFAULT_SIZE[id],
      hidden: hidden === true,
      ...(tall === true ? { tall: true } : {}),
      range: ranges?.includes(range as TileTimeRange) ? range as TileTimeRange : DEFAULT_RANGE[id] ?? 'today',
    });
  }
  // Saved order first, then any widget added since the layout was saved.
  return [...byId.values(), ...base.filter((d) => !byId.has(d.id))];
}

export function loadLayout(): DashboardItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultLayout();
    const items = normalize(JSON.parse(raw));
    // A working copy still holding the old eight-tile Overview moves to the one-screen Overview.
    return items.filter(d => !d.hidden).map(d => d.id).join() === OLD_OVERVIEW ? defaultLayout() : items;
  } catch {
    return defaultLayout();
  }
}

export function saveLayout(items: DashboardItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, items }));
  } catch { /* quota */ }
}

export type SavedLayouts = { active: string; saved: Record<string, DashboardItem[]> };

export function loadSaved(): SavedLayouts {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUTS_KEY) ?? 'null') as Partial<SavedLayouts> | null;
    const saved: Record<string, DashboardItem[]> = {};
    const renamed: Record<string, string> = {};
    // A saved layout whose name a newer preset now uses (for example "Everything") keeps its items under "<name> (mine)".
    for (const [name, items] of Object.entries(raw?.saved ?? {})) {
      let key = name;
      for (let i = 1; PRESETS[key] || saved[key] || raw?.saved?.[key] && key !== name; i++) key = i === 1 ? `${name} (mine)` : `${name} (mine ${i})`;
      if (key !== name) renamed[name] = key;
      saved[key] = normalize(items);
    }
    const wanted = typeof raw?.active === 'string' ? renamed[raw.active] ?? raw.active : '';
    const active = PRESETS[wanted] || saved[wanted] ? wanted : DEFAULT_PRESET;
    return { active, saved };
  } catch {
    return { active: DEFAULT_PRESET, saved: {} };
  }
}

export function storeSaved(layouts: SavedLayouts) {
  try {
    localStorage.setItem(LAYOUTS_KEY, JSON.stringify(layouts));
  } catch { /* quota */ }
}
