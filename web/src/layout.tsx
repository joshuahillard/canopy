// Column widths and collapse state for the nav, chat list and Canopy panel.
// Drag a divider to resize within limits; collapse any column the way the Canopy panel collapses.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { MessagesSquare, PanelLeftOpen } from 'lucide-react';
import { IconButton } from './ui';

export interface Layout { nav: number; list: number; panel: number; navOpen: boolean; listOpen: boolean }
export const LIMITS = { nav: [180, 340], list: [240, 520], panel: [320, 720] } as const;
const DEFAULT: Layout = { nav: 216, list: 300, panel: 400, navOpen: true, listOpen: true };
const KEY = 'canopy.layout';
const clamp = (k: keyof typeof LIMITS, v: number) => Math.round(Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v)));

export function useLayout(): [Layout, (patch: Partial<Layout>) => void] {
  const [layout, setLayout] = useState<Layout>(() => {
    try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULT; }
  });
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(layout)); }, [layout]);
  const update = useCallback((patch: Partial<Layout>) => setLayout((l) => {
    const next = { ...l, ...patch };
    for (const k of ['nav', 'list', 'panel'] as const) next[k] = clamp(k, next[k]);
    return next;
  }), []);
  return [layout, update];
}

/** A vertical drag handle. `side` says which way a positive drag grows the column. */
export function Splitter({ left, label, value, min, max, grow = 1, onChange, onDragging }: {
  left: number | string; label: string; value: number; min: number; max: number; grow?: 1 | -1;
  onChange: (v: number) => void; onDragging: (on: boolean) => void;
}) {
  const start = useRef<{ x: number; v: number } | null>(null);
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, v: value };
    onDragging(true);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (start.current) onChange(start.current.v + grow * (e.clientX - start.current.x));
  };
  const up = () => { start.current = null; onDragging(false); };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      className="aw-splitter"
      style={{ left }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={() => onChange((min + max) / 2)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          onChange(value + grow * (e.key === 'ArrowRight' ? 16 : -16));
        }
      }}
    />
  );
}

/** Buttons that bring back collapsed columns, shown at the top left of the center. */
export function ReopenRail({ layout, onChange }: { layout: Layout; onChange: (p: Partial<Layout>) => void }) {
  if (layout.navOpen && layout.listOpen) return null;
  return (
    <div className="absolute left-2 top-2 z-10 flex flex-col gap-1">
      {!layout.navOpen && <IconButton icon={PanelLeftOpen} label="Show menu" onClick={() => onChange({ navOpen: true })} />}
      {!layout.listOpen && <IconButton icon={MessagesSquare} label="Show chats" onClick={() => onChange({ listOpen: true })} />}
    </div>
  );
}
