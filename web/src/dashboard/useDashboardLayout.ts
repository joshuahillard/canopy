import { useCallback, useEffect, useMemo, useState } from 'react';
import { WIDGET_LABELS, rangesOf, type DashboardItem, type ItemId, type TileTimeRange, type WidgetSize } from './types';
import { DEFAULT_PRESET, MAX_SETS, PRESETS, normalize, normalizeSets, defaultLayout, loadLayout, loadSaved, loadSets, saveLayout, storeSaved, storeSets, type DashboardSets, type SavedLayouts } from './storage';
import type { CustomChart, DataSet } from './facts';

const RANGE_ORDER: TileTimeRange[] = ['today', 'days7', 'days30', 'days90', 'year', 'all'];
const nearestRange = (id: ItemId, range: TileTimeRange): TileTimeRange => {
  const allowed = rangesOf(id) ?? [range];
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
  const [sets, setSets] = useState<DashboardSets>(() => loadSets());
  const { dataSets, charts } = sets;
  const labelOf = useCallback((id: ItemId) => id.startsWith('chart:') ? charts.find((c) => `chart:${c.id}` === id)?.title ?? 'Chart' : WIDGET_LABELS[id as keyof typeof WIDGET_LABELS], [charts]);

  useEffect(() => {
    saveLayout(items);
    // Edits to a custom layout save into it; preset edits stay in the working layout until saved as a new one.
    setLayouts((l) => (l.saved[l.active] && l.saved[l.active] !== items ? { ...l, saved: { ...l.saved, [l.active]: items } } : l));
  }, [items]);

  useEffect(() => {
    storeSaved(layouts);
  }, [layouts]);

  useEffect(() => {
    storeSets(sets);
  }, [sets]);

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
  const exportLayout = useCallback(() => JSON.stringify({ canopyLayout: 1, name: layouts.active, items, dataSets, charts }), [items, layouts.active, dataSets, charts]);

  /** Saves a pasted layout under a free name and switches to it. Returns an error message or null. */
  const importLayout = useCallback((text: string): string | null => {
    let raw: { canopyLayout?: unknown; name?: unknown; items?: unknown; dataSets?: unknown; charts?: unknown };
    if (text.length > 60000) return 'That layout is too long.';
    try { raw = JSON.parse(text); } catch { return 'That is not a Canopy layout.'; }
    if (raw?.canopyLayout !== 1 || !Array.isArray(raw.items)) return 'That is not a Canopy layout.';
    // Imported sets and charts replace local ones with the same id and add the rest.
    const incoming = normalizeSets({ dataSets: raw.dataSets, charts: raw.charts });
    const merge = <T extends { id: string }>(mine: T[], theirs: T[]) => [...mine.filter((m) => !theirs.some((t) => t.id === m.id)), ...theirs].slice(0, MAX_SETS);
    const merged = { dataSets: merge(dataSets, incoming.dataSets), charts: merge(charts, incoming.charts) };
    const next = normalize(raw.items, new Set(merged.charts.map((c) => c.id)));
    const base = (typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Imported').slice(0, 34);
    let name = PRESETS[base] || layouts.saved[base] ? `${base} (shared)` : base;
    for (let i = 2; PRESETS[name] || layouts.saved[name]; i++) name = `${base} (shared ${i})`;
    setSets(merged);
    setLayouts((l) => ({ active: name, saved: { ...l.saved, [name]: next } }));
    setItems(next);
    setAnnounce(`Added layout ${name}`);
    return null;
  }, [layouts.saved, dataSets, charts]);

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

  const setSize = useCallback((id: ItemId, size: WidgetSize) => {
    setItems((p) => p.map((i) => (i.id === id ? { ...i, size } : i)));
  }, []);

  const setTall = useCallback((id: ItemId, tall: boolean) => {
    setItems((p) => p.map((i) => (i.id === id ? { ...i, tall } : i)));
  }, []);

  const hide = useCallback((id: ItemId) => {
    setItems((p) => p.map((i) => (i.id === id ? { ...i, hidden: true } : i)));
  }, []);

  const show = useCallback((id: ItemId) => {
    setItems((p) => p.map((i) => (i.id === id ? { ...i, hidden: false } : i)));
  }, []);

  const setRange = useCallback((id: ItemId, range: TileTimeRange) => {
    setItems((p) => p.map((i) => (i.id === id ? { ...i, range } : i)));
  }, []);

  /** Sets every ranged widget to the range, or the nearest one it offers. */
  const setAllRanges = useCallback((range: TileTimeRange) => {
    setItems((p) => p.map((i) => (rangesOf(i.id) && !i.dataSet ? { ...i, range: nearestRange(i.id, range) } : i)));
    setAnnounce(`All widgets set to ${range}`);
  }, []);

  /** The header range that would produce every visible widget's current range, else null (Mixed). */
  const commonRange = useMemo(() => {
    const ranged = items.filter((i) => !i.hidden && !i.dataSet && rangesOf(i.id));
    if (!ranged.length) return null;
    return RANGE_ORDER.find((r) => ranged.every((i) => (i.range ?? 'today') === nearestRange(i.id, r))) ?? null;
  }, [items]);

  const announceMove = useCallback((id: ItemId, toIndex: number) => {
    const label = labelOf(id);
    setAnnounce(`Moved ${label} to position ${toIndex + 1} of ${visible.length}`);
  }, [visible.length, labelOf]);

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

  const dropOn = useCallback((dragId: ItemId, targetId: ItemId) => {
    const vis = items.filter((i) => !i.hidden);
    const from = vis.findIndex((i) => i.id === dragId);
    const to = vis.findIndex((i) => i.id === targetId);
    if (from < 0 || to < 0) return;
    reorder(from, to);
  }, [items, reorder]);

  const moveByKey = useCallback((id: ItemId, delta: number) => {
    const vis = items.filter((i) => !i.hidden);
    const from = vis.findIndex((i) => i.id === id);
    if (from < 0) return;
    const to = Math.max(0, Math.min(vis.length - 1, from + delta));
    if (to === from) return;
    reorder(from, to);
  }, [items, reorder]);

  const saveDataSet = useCallback((set: DataSet) => {
    setSets((p) => ({ ...p, dataSets: p.dataSets.some((d) => d.id === set.id) ? p.dataSets.map((d) => (d.id === set.id ? set : d)) : [...p.dataSets, set].slice(0, MAX_SETS) }));
    setAnnounce(`Saved data set ${set.name}`);
  }, []);

  /** Widgets and charts that used the set fall back to the dashboard range. */
  const deleteDataSet = useCallback((id: string) => {
    setSets((p) => ({ dataSets: p.dataSets.filter((d) => d.id !== id), charts: p.charts.map((c) => (c.dataSet === id ? { ...c, dataSet: null } : c)) }));
    setItems((p) => p.map((i) => {
      if (i.dataSet !== id) return i;
      const { dataSet: _gone, ...rest } = i;
      return rest;
    }));
    setAnnounce('Deleted data set');
  }, []);

  const setSource = useCallback((id: ItemId, dataSetId: string | null) => {
    setItems((p) => p.map((i) => {
      if (i.id !== id) return i;
      const { dataSet: _old, ...rest } = i;
      return dataSetId ? { ...rest, dataSet: dataSetId } : rest;
    }));
  }, []);

  const addChart = useCallback((chart: CustomChart) => {
    setSets((p) => ({ ...p, charts: [...p.charts.filter((c) => c.id !== chart.id), chart].slice(0, MAX_SETS) }));
    setItems((p) => [...p.filter((i) => i.id !== `chart:${chart.id}`), { id: `chart:${chart.id}`, size: 2, hidden: false }]);
    setAnnounce(`Added chart ${chart.title}`);
  }, []);

  const updateChart = useCallback((chart: CustomChart) => {
    setSets((p) => ({ ...p, charts: p.charts.map((c) => (c.id === chart.id ? chart : c)) }));
  }, []);

  const removeChart = useCallback((id: string) => {
    setSets((p) => ({ ...p, charts: p.charts.filter((c) => c.id !== id) }));
    setItems((p) => p.filter((i) => i.id !== `chart:${id}`));
    setAnnounce('Removed chart');
  }, []);

  return {
    dataSets,
    charts,
    labelOf,
    saveDataSet,
    deleteDataSet,
    setSource,
    addChart,
    updateChart,
    removeChart,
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
