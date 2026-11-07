export type Color = 'gray' | 'red' | 'orange' | 'amber' | 'green' | 'teal' | 'blue' | 'purple' | 'pink';
export const COLORS: Color[] = ['gray', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'purple', 'pink'];
export interface Opt { name: string; color: Color }
export type OptField = 'client' | 'type' | 'priority' | 'health';
export type ShownKey = 'client' | 'type' | 'priority' | 'health' | 'owner' | 'due' | 'size' | 'blocked';
export const SHOWN_KEYS: ShownKey[] = ['client', 'type', 'priority', 'health', 'owner', 'due', 'size', 'blocked'];
export type GroupKey = 'status' | 'owner' | 'client' | 'type' | 'priority';
export type SortKey = 'manual' | 'due' | 'priority' | 'updated';
export interface Filters { owner: string[]; client: string[]; type: string[]; priority: string[]; health: string[]; blocked: boolean; overdue: boolean; gaps: boolean }
export interface View { name: string; groupBy: GroupKey; swimlane: GroupKey | null; filters: Filters; sort: SortKey; shown: ShownKey[]; me: boolean }
export interface BoardCfg { options: Record<OptField, Opt[]>; people: Opt[]; me: string; wip: Record<string, number>; listColors: Record<string, Color>; nextUp: string[]; active: string[]; pull: boolean; ownerCeiling: number; views: View[]; view: string; collapsedGroups: string[] }

export const defaultView = (name = 'Board'): View => ({
  name, groupBy: 'status', swimlane: null, sort: 'manual', shown: [...SHOWN_KEYS], me: false,
  filters: { owner: [], client: [], type: [], priority: [], health: [], blocked: false, overdue: false, gaps: false },
});

export const defaultCfg = (): BoardCfg => ({
  options: {
    client: [], type: [],
    priority: [{ name: 'Urgent', color: 'red' }, { name: 'High', color: 'orange' }, { name: 'Normal', color: 'blue' }, { name: 'Low', color: 'gray' }],
    health: [{ name: 'On track', color: 'green' }, { name: 'At risk', color: 'amber' }, { name: 'Off track', color: 'red' }],
  },
  people: [], me: '', wip: {}, listColors: {}, nextUp: [], active: [], pull: true, ownerCeiling: 3, views: [defaultView()], view: 'Board', collapsedGroups: [],
});

const parse = (s: string | null): Record<string, unknown> => {
  try { const o = JSON.parse(s ?? ''); if (o && typeof o === 'object' && !Array.isArray(o)) return o; } catch { /* fall through */ }
  return { 'kanban-plugin': 'board' };
};

export function readCfg(settings: string | null): BoardCfg {
  const d = defaultCfg();
  const o = parse(settings).canopy;
  const c: Partial<BoardCfg> = o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  const cfg = { ...d, ...c, options: { ...d.options, ...c.options } };
  if (!Array.isArray(cfg.views) || !cfg.views.length) { cfg.views = d.views; cfg.view = d.view; }
  cfg.views = cfg.views.map((v) => ({ ...defaultView(v.name), ...v, filters: { ...defaultView().filters, ...v.filters } }));
  return cfg;
}

export const writeCfg = (settings: string | null, cfg: BoardCfg): string => JSON.stringify({ ...parse(settings), canopy: cfg });

export const isCollapsed = (settings: string | null, index: number): boolean => {
  const a = parse(settings)['list-collapse'];
  return Array.isArray(a) && a[index] === true;
};

export function setCollapsed(settings: string | null, listCount: number, index: number, value: boolean): string {
  const o = parse(settings);
  const old = Array.isArray(o['list-collapse']) ? (o['list-collapse'] as unknown[]) : [];
  const a = Array.from({ length: listCount }, (_, i) => old[i] === true);
  a[index] = value;
  return JSON.stringify({ ...o, 'list-collapse': a });
}

/** The positional list-collapse flags after lists move or go: each list keeps the flag it had in `prev`. */
export function moveCollapsed(settings: string | null, prev: { id: string }[], next: { id: string }[]): string | null {
  const o = parse(settings);
  const a = o['list-collapse'];
  if (!Array.isArray(a)) return settings;
  return JSON.stringify({ ...o, 'list-collapse': next.map((l) => a[prev.findIndex((p) => p.id === l.id)] === true) });
}

/** Settings keyed by list title (WIP limit, color, Next up and Active roles) follow a renamed list. */
export function renameListCfg(cfg: BoardCfg, from: string, to: string): BoardCfg {
  const move = <T>(r: Record<string, T>) => {
    if (!(from in r)) return r;
    const { [from]: v, ...rest } = r;
    return { ...rest, [to]: v };
  };
  const swap = (titles: string[]) => titles.map((t) => (t === from ? to : t));
  return { ...cfg, wip: move(cfg.wip), listColors: move(cfg.listColors), nextUp: swap(cfg.nextUp), active: swap(cfg.active) };
}

export function optColor(cfg: BoardCfg, field: OptField | 'owner', value: string | null): Color | null {
  if (!value) return null;
  return (field === 'owner' ? cfg.people : cfg.options[field]).find((o) => o.name === value)?.color ?? null;
}
