// Column widths and collapse state for the nav, chat list and Canopy panel.
// Drag a divider to resize within limits; collapse any column the way the Canopy panel collapses.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { MessagesSquare, PanelLeftOpen } from 'lucide-react';
import { IconButton } from './ui';

export interface Layout {
  nav: number; list: number; panel: number;
  navOpen: boolean; listOpen: boolean; navPinned: boolean;
  /** The user folded the menu to its icon rail. */
  navCollapsed: boolean;
}
export const LIMITS = { nav: [260, 480], list: [280, 520], panel: [280, 720] } as const;
export const BP_NAV = 1000;
/** Below this width Canopy uses the phone layout: a bottom bar and the sidebar as a drawer. */
export const BP_PHONE = 600;
/** Below this window width the Canopy panel opens as an overlay sheet so the chat keeps its room. */
export const BP_PANEL = 1280;
export const BP_LIST = 900;
export const NAV_RAIL = 56;
export const CHAT_MIN = 640;
export const BP_CENTER = 800;
/** Chat width while Follow workers gives the agent tree the screen. */
export const FOLLOW_CHAT = 360;
/** How long the tree keeps the screen after the last worker finishes. */
export const FOLLOW_LINGER_MS = 5000;
export const centerColumnMin = (vw: number) => (vw < BP_CENTER ? 0 : Math.min(CHAT_MIN, vw - NAV_RAIL - LIMITS.list[0]));
const DEFAULT: Layout = { nav: 336, list: 300, panel: 300, navOpen: true, listOpen: true, navPinned: false, navCollapsed: false };
const KEY = 'canopy.layout.v4';
/** v2 saved the old 400 px Canopy default; carry its other choices over once with the panel cut to the new default. */
const OLD_KEY = 'canopy.layout.v2';
const PREV_KEY = 'canopy.layout.v3';
const clamp = (k: keyof typeof LIMITS, v: number) => Math.round(Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v)));

export function useLayout(): [Layout, (patch: Partial<Layout>) => void] {
  const [layout, setLayout] = useState<Layout>(() => {
    try {
      const saved = localStorage.getItem(KEY);
      const parsed = JSON.parse(saved ?? localStorage.getItem(PREV_KEY) ?? localStorage.getItem(OLD_KEY) ?? '{}') as Partial<Layout>;
      if (saved === null && parsed.panel !== undefined) parsed.panel = Math.min(parsed.panel, DEFAULT.panel);
      // v3 saved the width of the old nav column; the one column starts at its own default.
      if (saved === null) delete parsed.nav;
      const merged = { ...DEFAULT, ...parsed, listOpen: true, navPinned: !!parsed.navPinned, navCollapsed: !!parsed.navCollapsed };
      return { ...merged, nav: clamp('nav', merged.nav), list: clamp('list', merged.list) };
    } catch { return DEFAULT; }
  });
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(layout)); }, [layout]);
  const update = useCallback((patch: Partial<Layout>) => setLayout((l) => {
    const next = { ...l, ...patch };
    for (const k of ['nav', 'list', 'panel'] as const) next[k] = clamp(k, next[k]);
    return next;
  }), []);
  return [layout, update];
}

/** A full page (Board, Automations, Inbox) keeps the one column as it is; hand changes last for that visit only. Derived only: nothing here is saved. */
export function pageLayout(saved: Layout, pageOpen: boolean, visit: Partial<Layout> = {}): Layout {
  return pageOpen ? { ...saved, ...visit } : saved;
}

/** The layout to render. While a page is open, nav and list changes made by hand last for that visit only and never reach the saved layout. */
export function usePageLayout(saved: Layout, setSaved: (patch: Partial<Layout>) => void, pageOpen: boolean): [Layout, (patch: Partial<Layout>) => void] {
  const [visit, setVisit] = useState<Partial<Layout>>({});
  useEffect(() => { if (!pageOpen) setVisit({}); }, [pageOpen]);
  const set = useCallback((patch: Partial<Layout>) => {
    if (!pageOpen) { setSaved(patch); return; }
    const mine: Partial<Layout> = {}; const rest: Partial<Layout> = {};
    for (const k of Object.keys(patch) as (keyof Layout)[]) ((k === 'nav' || k === 'list' || k === 'navCollapsed' || k === 'navPinned') ? mine : rest)[k] = patch[k] as never;
    for (const k of ['nav', 'list'] as const) if (mine[k] !== undefined) mine[k] = clamp(k, mine[k]);
    if (Object.keys(mine).length) setVisit((v) => ({ ...v, ...mine }));
    if (Object.keys(rest).length) setSaved(rest);
  }, [pageOpen, setSaved]);
  return [pageLayout(saved, pageOpen, visit), set];
}

/** After leaving by hand, Follow workers returns only for a worker that was not running when the user left. */
export function followReenters(leftWith: string[] | null, running: string[]): boolean {
  return running.length > 0 && (leftWith === null || running.some((id) => !leftWith.includes(id)));
}

/**
 * Follow workers: on while workers run in the open chat, off FOLLOW_LINGER_MS after the last one finishes.
 * Leaving by hand holds until a new worker starts or another chat opens.
 */
export function useFollowWorkers(enabled: boolean, running: string[], chatKey: string): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const [leftWith, setLeftWith] = useState<string[] | null>(null);
  const runningKey = running.join(',');
  const runningRef = useRef(running);
  runningRef.current = running;
  useEffect(() => { setOn(false); setLeftWith(null); }, [chatKey]);
  useEffect(() => {
    if (!enabled) return;
    if (runningRef.current.length) {
      if (followReenters(leftWith, runningRef.current)) { setLeftWith(null); setOn(true); }
      return;
    }
    setLeftWith(null);
    const timer = setTimeout(() => setOn(false), FOLLOW_LINGER_MS);
    return () => clearTimeout(timer);
  }, [enabled, runningKey, leftWith]);
  const leave = useCallback(() => { setLeftWith(runningRef.current); setOn(false); }, []);
  return [enabled && on, leave];
}

export const pageZoom = () => parseFloat(document.documentElement.style.zoom) || 1;
export const viewportWidth = (inner: number, zoom: number) => Math.floor(inner / zoom);

export function useViewportWidth(): number {
  const [w, setW] = useState(() => (typeof window !== 'undefined' ? viewportWidth(window.innerWidth, pageZoom()) : BP_NAV));
  useEffect(() => {
    const ro = new ResizeObserver(() => setW(viewportWidth(window.innerWidth, pageZoom())));
    ro.observe(document.documentElement);
    return () => ro.disconnect();
  }, []);
  return w;
}

export interface ShellGeometry {
  vw: number;
  navRail: boolean;
  navW: number;
  listDrawer: boolean;
  listW: number;
  panelOverlay: boolean;
  /** Docked panel width after making room for the chat column, or the overlay sheet width. */
  panelW: number;
  showNavSplitter: boolean;
  showListSplitter: boolean;
  showPanelSplitter: boolean;
  /** Follow workers is on: menu at its rail, chat list folded, chat at FOLLOW_CHAT, the tree takes the rest. */
  follow: boolean;
}

export function shellGeometry(layout: Layout, vw: number, panelOpen: boolean, listDrawerOpen: boolean, follow = false): ShellGeometry {
  // Phone: the center takes the screen; the menu is a drawer and the Canopy panel a full-width sheet.
  if (vw < BP_PHONE) return { vw, navRail: false, navW: 0, listDrawer: false, listW: 0, panelOverlay: true, panelW: vw,
    showNavSplitter: false, showListSplitter: false, showPanelSplitter: false, follow: false };
  if (follow && vw >= BP_LIST) {
    const navW = layout.navOpen ? NAV_RAIL : 0;
    return { vw, navRail: true, navW, listDrawer: false, listW: 0, panelOverlay: false, panelW: vw - navW - FOLLOW_CHAT,
      showNavSplitter: false, showListSplitter: false, showPanelSplitter: false, follow: true };
  }
  // Chats live in the one nav column now: there is no separate list column or drawer.
  const listDrawer = false;
  const listW = 0;
  const fits = (nav: number) => vw - nav - listW - CHAT_MIN >= LIMITS.panel[0];
  // An open panel folds the menu to its rail when that is what lets it dock beside the chat.
  const navRail = layout.navOpen && (layout.navCollapsed || !layout.navPinned
    && (vw < BP_NAV || (panelOpen && vw >= BP_PANEL && !fits(layout.nav) && fits(NAV_RAIL))));
  const navW = layout.navOpen ? (navRail ? NAV_RAIL : layout.nav) : 0;
  // The docked panel gives way so the chat keeps CHAT_MIN; below the panel minimum it becomes an overlay sheet.
  const room = vw - navW - listW - CHAT_MIN;
  const panelOverlay = vw < BP_PANEL || room < LIMITS.panel[0];
  // A narrow sheet covers the whole center instead of half-covering the transcript.
  const sheetW = vw < BP_CENTER ? vw - navW : Math.min(layout.panel, vw - navW);
  const panelW = panelOverlay ? sheetW : Math.min(layout.panel, room);
  return {
    panelW,
    vw,
    navRail,
    navW,
    listDrawer,
    listW,
    panelOverlay,
    showNavSplitter: layout.navOpen && !navRail && vw >= BP_NAV,
    showListSplitter: false,
    showPanelSplitter: panelOpen && !panelOverlay,
    follow: false,
  };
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

/** Bring back fully collapsed columns (not used for rail or drawer modes). */
export function ReopenRail({ layout, onChange, geom, onOpenListDrawer }: {
  layout: Layout;
  onChange: (p: Partial<Layout>) => void;
  geom: ShellGeometry;
  onOpenListDrawer?: () => void;
}) {
  const showNav = !layout.navOpen;
  const showListDrawer = geom.listDrawer && !!onOpenListDrawer;
  if (!showNav && !showListDrawer) return null;
  return (
    <div className="aw-reopen-rail">
      {showNav && <IconButton className="aw-reopen-btn" icon={PanelLeftOpen} label="Show sidebar" onClick={() => onChange({ navOpen: true })} />}
      {showListDrawer && (
        <IconButton className="aw-reopen-btn" icon={MessagesSquare} label="Open chat list" onClick={onOpenListDrawer} />
      )}
    </div>
  );
}
