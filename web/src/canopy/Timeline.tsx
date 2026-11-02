import { ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { LEAF_LABEL, type Branch, type BranchStatus, type CanopyTree, type LeafKind } from './treeModel.ts';
import { shortAge, tokensLabel } from './live.ts';
import { axisTicks, barEnd, barStart, fitWindow, runOrigin, laneColor, laneLine, laneMeta, laneSections, panWindow, PROBLEM_WORD, zoomWindow, type Lane, type Window } from './lanes.ts';
import { smallButton } from './Legend';

const STATUS_WORD: Record<BranchStatus, string> = { running: 'Running', quiet: 'Quiet', waiting: 'Waiting on you', done: 'Returned', failed: 'Failed' };
const STATUS_COLOR: Record<BranchStatus, string> = { running: 'var(--working)', quiet: 'var(--waiting)', waiting: 'var(--waiting)', done: 'var(--done)', failed: 'var(--stale)' };
const LEAF_SINGULAR: Record<LeafKind, string> = { read: 'read', edit: 'edit', search: 'search', run: 'command', web: 'web', browser: 'browser', agent: 'dispatch', other: 'other tool' };
const ZOOM_STEP = 1.6;
const MAX_TICKS_PER_BAR = 200;

interface Props {
  tree: CanopyTree; now: number; follow: boolean; reduced: boolean;
  selected: string | null; onSelect: (id: string | null) => void; onOpen: (id: string) => void;
}

const pct = (t: number, w: Window) => ((t - w.t0) / (w.t1 - w.t0)) * 100;

const statusWord = (b: Branch) => (b.status === 'done' && !b.parentId ? 'Idle' : STATUS_WORD[b.status]);
const clockTime = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Evenly sampled tool calls so a busy bar draws at most MAX_TICKS_PER_BAR ticks. */
function sampleTicks(b: Branch): number[] {
  const n = b.tools.length;
  if (n <= MAX_TICKS_PER_BAR) return b.tools.map(t => t.ts);
  const step = n / MAX_TICKS_PER_BAR;
  return Array.from({ length: MAX_TICKS_PER_BAR }, (_, i) => b.tools[Math.floor(i * step)].ts);
}

export function Timeline({ tree, now, follow, reduced, selected, onSelect, onOpen }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const axisTrack = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const cardId = useId();
  const [win, setWin] = useState<Window | null>(null);
  const [trackWidth, setTrackWidth] = useState(240);
  const [hover, setHover] = useState<{ id: string; x: number } | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const pinnedRight = useRef(true);
  const lastFitEnd = useRef<number>(0);

  const sections = useMemo(() => laneSections(tree), [tree]);
  const fit = useMemo(() => fitWindow(tree, tree.at), [tree]);
  const origin = runOrigin(tree);
  const window_ = win ?? fit;
  const active = tree.trunk.status !== 'done' || sections.now.length > 0;
  const lanes = useMemo(() => [sections.main, ...sections.now, ...sections.rest], [sections]);
  const order = useMemo(() => lanes.map(l => l.branch.id), [lanes]);
  const restAllFinished = sections.rest.every(l => l.branch.status === 'done' || l.branch.status === 'failed');
  const restTitle = restAllFinished ? 'Finished' : 'Workers';

  // A zoomed window held at the right edge ends just past now, never in empty future time.
  const nowT = Math.min(now, tree.at);
  const atNow = useCallback((span: number): Window => {
    const t1 = Math.min(fit.t1, nowT + span * 0.03);
    return { t0: Math.max(fit.t0, t1 - span), t1 };
  }, [fit, nowT]);

  // A new session starts fitted; a zoomed window pinned to now rides along with it while Follow is on.
  useEffect(() => { setWin(null); pinnedRight.current = true; }, [tree.sessionKey]);
  useEffect(() => {
    const prev = lastFitEnd.current;
    lastFitEnd.current = fit.t1;
    if (!win || !follow || !active || !pinnedRight.current || prev === fit.t1) return;
    setWin(atNow(win.t1 - win.t0));
  }, [fit, follow, active, win, atNow]);

  const applyWindow = useCallback((next: Window) => {
    const span = next.t1 - next.t0;
    pinnedRight.current = next.t1 >= atNow(span).t1 - 1;
    setWin(span >= fit.t1 - fit.t0 - 1 ? null : pinnedRight.current ? atNow(span) : next);
  }, [fit, atNow]);
  const zoomBy = useCallback((factor: number, anchor?: number) => {
    const w = win ?? fit;
    // Held at now, zoom keeps now in place; otherwise it zooms around the centre.
    const at = anchor ?? (pinnedRight.current ? Math.min(1, Math.max(0, (nowT - w.t0) / (w.t1 - w.t0))) : 0.5);
    applyWindow(zoomWindow(w, factor, at, fit));
  }, [applyWindow, win, fit, nowT]);
  const panBy = useCallback((fraction: number) => applyWindow(panWindow(win ?? fit, fraction, fit)), [applyWindow, win, fit]);
  const fitAll = useCallback(() => { pinnedRight.current = true; setWin(null); }, []);

  useLayoutEffect(() => {
    const el = axisTrack.current;
    if (!el) return;
    const measure = () => setTrackWidth(Math.max(80, el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Wheel: over the axis it zooms; Ctrl or Meta zooms anywhere; Shift or a sideways wheel pans; a plain wheel scrolls the list.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const overAxis = !!axisTrack.current && axisTrack.current.contains(e.target as Node);
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (overAxis || e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = axisTrack.current!.getBoundingClientRect();
        const anchor = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
        zoomBy(e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, anchor);
      } else if (e.shiftKey || sideways) {
        e.preventDefault();
        const delta = sideways ? e.deltaX : e.deltaY;
        panBy(Math.sign(delta) * 0.15);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomBy, panBy]);

  // Lanes that arrive after first paint fade in; the first paint shows everything at once.
  const entering = useMemo(() => {
    const ids = new Set(order);
    if (!seen.current) { seen.current = ids; return new Set<string>(); }
    const fresh = new Set<string>();
    for (const id of ids) if (!seen.current.has(id)) fresh.add(id);
    seen.current = ids;
    return fresh;
  }, [order]);

  const tabbable = focusId && order.includes(focusId) ? focusId : selected && order.includes(selected) ? selected : order[0];

  // A focused lane that moves between sections remounts; its focus follows it instead of dropping to the page.
  const lastFocused = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = lastFocused.current;
    if (id && document.activeElement === document.body) root.current?.querySelector<HTMLElement>(`[data-lane-id="${CSS.escape(id)}"]`)?.focus();
  });

  // The card stays while the pointer crosses from the lane onto it (WCAG 1.4.13), and Escape dismisses it.
  const leaveTimer = useRef(0);
  const holdCard = () => window.clearTimeout(leaveTimer.current);
  const dropCard = (id: string) => {
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => setHover(h => (h?.id === id && document.activeElement?.getAttribute('data-lane-id') !== id ? null : h)), 160);
  };
  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);
  useEffect(() => {
    if (!hover) return;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setHover(null); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [hover]);

  const focusLane = (id: string) => {
    setFocusId(id);
    root.current?.querySelector<HTMLElement>(`[data-lane-id="${CSS.escape(id)}"]`)?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(ZOOM_STEP); return; }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(1 / ZOOM_STEP); return; }
    if (e.key === '0') { e.preventDefault(); fitAll(); return; }
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-lane-id]')?.dataset.laneId;
    if (!id) return;
    const i = order.indexOf(id);
    if (e.key === 'ArrowDown') { e.preventDefault(); focusLane(order[Math.min(order.length - 1, i + 1)]); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusLane(order[Math.max(0, i - 1)]); }
    else if (e.key === 'Home') { e.preventDefault(); focusLane(order[0]); }
    else if (e.key === 'End') { e.preventDefault(); focusLane(order[order.length - 1]); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(id); onOpen(id); }
  };

  // The hover card sits under its lane, flips above near the bottom and slides inside the viewport sideways.
  useLayoutEffect(() => {
    const el = card.current;
    if (!el || !hover) return;
    const row = root.current?.querySelector<HTMLElement>(`[data-lane-id="${CSS.escape(hover.id)}"]`);
    if (!row) return;
    const r = row.getBoundingClientRect();
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const below = r.bottom + 4 + h <= window.innerHeight - 8;
    const top = below ? r.bottom + 4 : Math.max(8, r.top - 4 - h);
    const left = Math.min(Math.max(8, hover.x - 24), window.innerWidth - w - 8);
    el.style.top = `${Math.round(top)}px`;
    el.style.left = `${Math.round(left)}px`;
  }, [hover, now]);

  const ticks = useMemo(() => axisTicks(window_, origin, Math.max(3, Math.floor(trackWidth / 64))), [window_, origin, trackWidth]);
  const nowPct = active ? pct(Math.min(now, tree.at), window_) : null;
  const showNow = nowPct !== null && nowPct >= 0 && nowPct <= 100;
  const hovered = hover ? tree.byId.get(hover.id) ?? null : null;

  const renderLane = (lane: Lane, level: number) => {
    const b = lane.branch;
    const id = b.id;
    const status = b.status;
    const line = laneLine(b, now);
    const meta = laneMeta(b);
    const begin = barStart(b, tree);
    const left = pct(begin, window_);
    const right = pct(barEnd(b, tree.at), window_);
    const problem = lane.problem;
    const style = { '--c': laneColor(b) } as CSSProperties;
    const classes = ['tl-lane', `is-${status}`, selected === id ? 'is-selected' : '', entering.has(id) && !reduced ? 'is-enter' : ''].filter(Boolean).join(' ');
    return <div key={id} role="treeitem" data-lane-id={id} aria-level={level} aria-selected={selected === id} tabIndex={tabbable === id ? 0 : -1}
      aria-label={`${b.name}${b.task ? `, ${b.task}` : ''}, ${statusWord(b)}, ${meta}, ${line}`} aria-describedby={hover?.id === id ? cardId : undefined}
      className={classes} style={style}
      onClick={() => { onSelect(id); onOpen(id); }}
      onFocus={() => { lastFocused.current = id; setFocusId(id); setHover(h => h?.id === id ? h : { id, x: root.current?.getBoundingClientRect().left ?? 8 }); }}
      onBlur={e => { if (e.currentTarget.isConnected) lastFocused.current = null; setHover(h => (h?.id === id ? null : h)); }}
      onPointerEnter={e => { holdCard(); setHover({ id, x: e.clientX }); }}
      onPointerLeave={() => dropCard(id)}>
      <div className="tl-label">
        {lane.indent > 0 && <span className="tl-guide" aria-hidden="true">{Array.from({ length: lane.indent }, (_, i) => <i key={i} />)}</span>}
        <div className="tl-text">
          <span className="tl-name" data-lane-name>{b.name}</span>
          {b.task && b.task !== line && <span className="tl-task">{b.task}</span>}
          <span className="tl-meta">{meta}</span>
          <span className="tl-line">
            {problem && <span className="tl-chip">{PROBLEM_WORD[problem]}</span>}
            <span>{line}</span>
          </span>
        </div>
      </div>
      <div className="tl-track" aria-hidden="true">
        {right >= 0 && left <= 100 && <div className={`tl-bar is-${status}`} style={{ left: `${left}%`, width: `max(3px, ${right - left}%)` }}>
          {sampleTicks(b).map((ts, i) => <i key={i} className="tl-tick" style={{ left: `${((ts - begin) / Math.max(1, barEnd(b, tree.at) - begin)) * 100}%` }} />)}
        </div>}
      </div>
    </div>;
  };

  return <div ref={root} className={`tl${reduced ? ' is-still' : ''}`} tabIndex={-1} onKeyDown={onKeyDown} onScroll={() => setHover(null)}>
    <div className="tl-axis">
      <div className="tl-axis-tools">
        <button type="button" className={`${smallButton} tl-btn`} aria-label="Zoom out" title="Zoom out (-)" onClick={() => zoomBy(1 / ZOOM_STEP)}><ZoomOut size={14} aria-hidden="true" /></button>
        <button type="button" className={`${smallButton} tl-btn`} aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomBy(ZOOM_STEP)}><ZoomIn size={14} aria-hidden="true" /></button>
        <button type="button" className={`${smallButton} tl-btn tl-btn-fit`} title="Fit the whole run (0)" aria-pressed={win === null} onClick={fitAll}>Fit</button>
      </div>
      <div ref={axisTrack} className="tl-axis-track" aria-hidden="true">
        {ticks.map((t, i) => <span key={t.t} className={`tl-axis-tick${i === 0 && t.label === '0' ? ' is-first' : ''}`} style={{ left: `${pct(t.t, window_)}%` }}>{t.label}</span>)}
        {showNow && <span className="tl-axis-now" style={{ left: `clamp(18px, ${nowPct}%, 100% - 18px)` }}>now</span>}
      </div>
    </div>
    <div className="tl-list" role="tree" aria-label="Workers">
      <div className="tl-grid" aria-hidden="true">
        {ticks.map(t => <span key={t.t} className="tl-gridline" style={{ left: `${pct(t.t, window_)}%` }} />)}
        {showNow && <span className="tl-nowline" style={{ left: `${nowPct}%` }} />}
      </div>
      {renderLane(sections.main, 1)}
      {sections.now.length > 0 && <div role="group" aria-label="Running now">
        <div className="tl-section is-live" aria-hidden="true">Running now <span className="tl-count">({sections.now.length})</span></div>
        {sections.now.map(l => renderLane(l, l.indent + 1))}
      </div>}
      {sections.rest.length > 0 && <div role="group" aria-label={restTitle}>
        <div className="tl-section" aria-hidden="true">{restTitle} <span className="tl-count">({sections.rest.length})</span></div>
        {sections.rest.map(l => renderLane(l, l.indent + 1))}
      </div>}
      {tree.branches.length === 0 && <p className="tl-empty">This chat sent no workers.</p>}
    </div>
    {hovered && <div ref={card} id={cardId} role="tooltip" className="tl-card" style={{ '--s': STATUS_COLOR[hovered.status] } as CSSProperties}
      onPointerEnter={holdCard} onPointerLeave={() => dropCard(hovered.id)}>
      <div className="tl-card-name">{hovered.name}</div>
      {hovered.task && <div className="tl-card-task">{hovered.task}</div>}
      <div className="tl-card-status">{statusWord(hovered)}</div>
      <dl>
        <dt>Model</dt><dd>{hovered.modelLabel}</dd>
        <dt>Started</dt><dd>{clockTime(barStart(hovered, tree))}</dd>
        <dt>Duration</dt><dd>{shortAge(Math.max(0, barEnd(hovered, tree.at) - barStart(hovered, tree)))}</dd>
        <dt>Tokens</dt><dd>{hovered.tokens > 0 ? tokensLabel(hovered.tokens) : 'Not reported'}</dd>
        {hovered.leaves.length > 0 && <><dt>Tools</dt><dd>{hovered.leaves.map(g => `${g.count} ${g.count === 1 ? LEAF_SINGULAR[g.kind] : LEAF_LABEL[g.kind].toLowerCase()}`).join(', ')}</dd></>}
        {hovered.reason && <><dt>Reason</dt><dd>{hovered.reason}</dd></>}
      </dl>
      <div className="tl-card-line">{laneLine(hovered, now)}</div>
    </div>}
  </div>;
}
