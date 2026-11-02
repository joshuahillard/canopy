import { DEFAULT_SIZE, WIDGET_IDS, type DashboardItem, type WidgetId } from './types';

// v2: widget set changed with the Home redesign; old layouts are dropped.
export const STORAGE_KEY = 'canopy.dashboard.v2';

export function defaultLayout(): DashboardItem[] {
  return WIDGET_IDS.map((id) => ({
    id,
    size: DEFAULT_SIZE[id],
    hidden: false,
    range: 'today' as const,
  }));
}

const isSize = (n: unknown): n is 1 | 2 | 3 => n === 1 || n === 2 || n === 3;
const isId = (id: unknown): id is WidgetId => typeof id === 'string' && (WIDGET_IDS as readonly string[]).includes(id);

function normalize(raw: unknown): DashboardItem[] {
  const base = defaultLayout();
  if (!raw || typeof raw !== 'object') return base;
  const items = (raw as { items?: unknown }).items;
  if (!Array.isArray(items)) return base;
  const byId = new Map<WidgetId, DashboardItem>();
  for (const row of items) {
    if (!row || typeof row !== 'object') continue;
    const id = (row as { id?: unknown }).id;
    if (!isId(id)) continue;
    const size = (row as { size?: unknown }).size;
    const hidden = (row as { hidden?: unknown }).hidden;
    const range = (row as { range?: unknown }).range;
    byId.set(id, {
      id,
      size: isSize(size) ? size : DEFAULT_SIZE[id],
      hidden: hidden === true,
      range: range === 'days7' ? 'days7' : 'today',
    });
  }
  // Saved order first, then any widget added since the layout was saved.
  return [...byId.values(), ...base.filter((d) => !byId.has(d.id))];
}

export function loadLayout(): DashboardItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultLayout();
    return normalize(JSON.parse(raw));
  } catch {
    return defaultLayout();
  }
}

export function saveLayout(items: DashboardItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, items }));
  } catch { /* quota */ }
}
