import { useCallback, useEffect, useMemo, useState } from 'react';
import { WIDGET_LABELS, type DashboardItem, type TileTimeRange, type WidgetId, type WidgetSize } from './types';
import { defaultLayout, loadLayout, saveLayout } from './storage';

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

  useEffect(() => {
    saveLayout(items);
  }, [items]);

  const visible = useMemo(() => items.filter((i) => !i.hidden), [items]);
  const hidden = useMemo(() => items.filter((i) => i.hidden), [items]);

  const reset = useCallback(() => {
    setItems(defaultLayout());
    setAnnounce('Dashboard reset to default');
  }, []);

  const setSize = useCallback((id: WidgetId, size: WidgetSize) => {
    setItems((p) => p.map((i) => (i.id === id ? { ...i, size } : i)));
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

  const announceMove = useCallback((id: WidgetId, toIndex: number) => {
    const label = WIDGET_LABELS[id];
    setAnnounce(`Moved ${label} to position ${toIndex + 1} of ${visible.length}`);
  }, [visible.length]);

  const reorder = useCallback((from: number, to: number) => {
    setItems((p) => {
      const vis = p.filter((i) => !i.hidden);
      const next = reorderVisible(p, from, to);
      if (next === p) return p;
      const id = vis[to]?.id ?? vis[from]?.id;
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
    reorder,
    dropOn,
    moveByKey,
    announce,
  };
}
