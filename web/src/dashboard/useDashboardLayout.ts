import { useCallback, useEffect, useMemo, useState } from 'react';
import { WIDGET_LABELS, WIDGET_RANGES, type DashboardItem, type TileTimeRange, type WidgetId, type WidgetSize } from './types';
import { DEFAULT_PRESET, PRESETS, normalize, defaultLayout, loadLayout, loadSaved, saveLayout, storeSaved, type SavedLayouts } from './storage';

const RANGE_ORDER: TileTimeRange[] = ['today', 'days7', 'days30', 'days90', 'year'];
const nearestRange = (id: WidgetId, range: TileTimeRange): TileTimeRange => {
  const allowed = WIDGET_RANGES[id] ?? [range];
  if (allowed.includes(range)) return range;
  const at = RANGE_ORDER.indexOf(range);
  return [...allowed].sort((a, b) => Math.abs(RANGE_ORDER.indexOf(a) - at) - Math.abs(RANGE_ORDER.indexOf(b) - at))[0];
};

function reorderVisible(all: DashboardItem[], from: number, to: number): DashboardItem[] {
  if (from === to) return all;
  const visIdx = all.map((i, idx) => (!i.hidden ? idx : -1)).filter((i) => i >= 0);
  const fromG = visIdx[from];
  const toG = visIdx[to];
  if (fromG === undefined || toG === undefined) return all;
  const next = all.slice();
  const [row] = next.splice(fromG, 1);
  next.splice(toG, 0, row);
  return next;
}

export function useDashboardLayout() {
  const [items, setItems] = useState<DashboardItem[]>(() => loadLayout());
  const [editing, setEditing] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [layouts, setLayouts] = useState<SavedLayouts>(() => loadSaved());

  useEffect(() => {
    saveLayout(items);
    // Edits to a custom layout save into it; preset edits stay in the working layout until saved as a new one.
    setLayouts((l) => (l.saved[l.active] && l.saved[l.active] !== items ? { ...l, saved: { ...l.saved, [l.active]: items } } : l));
  }, [items]);

  useEffect(() => {
    storeSaved(layouts);
  }, [layouts]);

  const names = useMemo(() => [...Object.keys(PRESETS), ...Object.keys(layouts.saved).sort()], [layouts.saved]);

  const applyLayout = useCallback((name: string) => {
    const next = PRESETS[name]?.() ?? layouts.saved[name];
    if (!next) return;
    setLayouts((l) => ({ ...l, active: name }));
    setItems(next);
    setAnnounce(`Switched to layout ${name}`);
  }, [layouts.saved]);

  const saveAs = useCallback((raw: string) => {
    const name = raw.trim().slice(0, 40);
    if (!name || PRESETS[name]) return false;
    setLayouts((l) => ({ active: name, saved: { ...l.saved, [name]: items } }));
    setAnnounce(`Saved layout ${name}`);
    return true;
  }, [items]);

  /** The current layout as text a teammate can paste. */
  const exportLayout = useCallback(() => JSON.stringify({ canopyLayout: 1, name: layouts.active, items }), [items, layouts.active]);

  /** Saves a pasted layout under a free name and switches to it. Returns an error message or null. */
  const importLayout = useCallback((text: string): string | null => {
    let raw: { canopyLayout?: unknown; name?: unknown; items?: unknown };
    if (text.length > 20000) return 'That layout is too long.';
    try { raw = JSON.parse(text); } catch { return 'That is not a Canopy layout.'; }
    if (raw?.canopyLayout !== 1 || !Array.isArray(raw.items)) return 'That is not a Canopy layout.';
    const next = normalize(raw.items);
    const base = (typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Imported').slice(0, 34);
    let name = PRESETS[base] || layouts.saved[base] ? `${base} (shared)` : base;
    for (let i = 2; PRESETS[name] || layouts.saved[name]; i++) name = `${base} (shared ${i})`;
    setLayouts((l) => ({ active: name, saved: { ...l.saved, [name]: next } }));
    setItems(next);
    setAnnounce(`Added layout ${name}`);
    return null;
  }, [layouts.saved]);

  const remove = useCallback((name: string) => {
    if (!layouts.saved[name]) return;
    if (layouts.active === name) setItems(PRESETS[DEFAULT_PRESET]());
    setLayouts((l) => {
      const saved = { ...l.saved };
      delete saved[name];
      return { active: l.active === name ? DEFAULT_PRESET : l.active, saved };
    });
    setAnnounce(`Deleted layout ${name}`);
  }, [layouts.saved, layouts.active]);

  const visible = useMemo(() => items.filter((i) => !i.hidden), [items]);
  const hidden = useMemo(() => items.filter((i) => i.hidden), [items]);

  const reset = useCallback(() => {
    const preset = PRESETS[layouts.active];
    setItems(preset ? preset() : defaultLayout());
    if (!preset) setLayouts((l) => ({ ...l, active: DEFAULT_PRESET }));
    setAnnounce('Dashboard reset to default');
  }, [layouts.active]);

  const setSize = useCallback((id: WidgetId, size: WidgetSize) => {
    setItems((p) => p.map((i) => (i.id === id ? { ...i, size } : i)));
  }, []);

  const setTall = useCallback((id: WidgetId, tall: boolean) => {
    setItems((p) => p.map((i) => (i.id === id ? { ...i, tall } : i)));
  }, []);

  const hide = useCallback((id: WidgetId) => {
    setItems((p) => p.map((i) => (i.id === id ? { ...i, hidden: true } : i)));
  }, []);

  const show = useCallback((id: WidgetId) => {
    setItems((p) => p.map((i) => (i.id === id ? { ...i, hidden: false } : i)));
  }, []);

  const setRange = useCallback((id: WidgetId, range: TileTimeRange) => {
    setItems((p) => p.map((i) => (i.id === id ? { ...i, range } : i)));
  }, []);

  /** Sets every ranged widget to the range, or the nearest one it offers. */
  const setAllRanges = useCallback((range: TileTimeRange) => {
    setItems((p) => p.map((i) => (WIDGET_RANGES[i.id] ? { ...i, range: nearestRange(i.id, range) } : i)));
    setAnnounce(`All widgets set to ${range}`);
  }, []);

  /** The header range that would produce every visible widget's current range, else null (Mixed). */
  const commonRange = useMemo(() => {
    const ranged = items.filter((i) => !i.hidden && WIDGET_RANGES[i.id]);
    if (!ranged.length) return null;
    return RANGE_ORDER.find((r) => ranged.every((i) => (i.range ?? 'today') === nearestRange(i.id, r))) ?? null;
  }, [items]);

  const announceMove = useCallback((id: WidgetId, toIndex: number) => {
    const label = WIDGET_LABELS[id];
    setAnnounce(`Moved ${label} to position ${toIndex + 1} of ${visible.length}`);
  }, [visible.length]);

  const reorder = useCallback((from: number, to: number) => {
    setItems((p) => {
      const vis = p.filter((i) => !i.hidden);
      const next = reorderVisible(p, from, to);
      if (next === p) return p;
      const id = vis[from]?.id;
      if (id) queueMicrotask(() => announceMove(id, to));
      return next;
    });
  }, [announceMove]);

  const dropOn = useCallback((dragId: WidgetId, targetId: WidgetId) => {
    const vis = items.filter((i) => !i.hidden);
    const from = vis.findIndex((i) => i.id === dragId);
    const to = vis.findIndex((i) => i.id === targetId);
    if (from < 0 || to < 0) return;
    reorder(from, to);
  }, [items, reorder]);

  const moveByKey = useCallback((id: WidgetId, delta: number) => {
    const vis = items.filter((i) => !i.hidden);
    const from = vis.findIndex((i) => i.id === id);
    if (from < 0) return;
    const to = Math.max(0, Math.min(vis.length - 1, from + delta));
    if (to === from) return;
    reorder(from, to);
  }, [items, reorder]);

  return {
    items,
    visible,
    hidden,
    editing,
    setEditing,
    reset,
    setSize,
    hide,
    show,
    setRange,
    setAllRanges,
    setTall,
    commonRange,
    reorder,
    dropOn,
    moveByKey,
    announce,
    layoutNames: names,
    activeLayout: layouts.active,
    isCustom: Boolean(layouts.saved[layouts.active]),
    applyLayout,
    saveAs,
    removeLayout: remove,
    exportLayout,
    importLayout,
  };
}
