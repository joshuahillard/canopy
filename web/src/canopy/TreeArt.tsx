import { Maximize2, Minus, Plus } from 'lucide-react';
import { animate, motion, type AnimationPlaybackControls } from 'motion/react';
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { leafEase } from '../ui/motion';
import { ENGINE_COLOR } from './Legend';
import { shortAge } from './live.ts';
import { LEAF_LABEL, type Branch, type BranchStatus, type CanopyTree, type LeafKind } from './treeModel.ts';
import { ancestorsOf, focusFallback, layoutTree, LABEL_PAD, META_LH, META_PX, metaText, NAME_LH, NAME_PX, PAD_TOP, USAGE_MISSING, USAGE_MISSING_WHY, type BranchLayout, type LeafLayout, type TreeLayout } from './treeArtLayout.ts';
import type { TreeArtProps } from './treeArtProps';
import { smallButton } from './Scrubber';

// The illustrative tree (mockup B). A slim trunk grows up from the chat start; workers leave it as tapered
// branches in their engine colour, crew sprouts from a parent's upward run, leaves mark tool calls and the
// tip says how the worker ended. Layout math lives in treeArtLayout.ts; this file draws and handles input.

const STATUS_WORD: Record<BranchStatus, string> = { running: 'Running', quiet: 'Gone quiet', waiting: 'Waiting for you', done: 'Returned', failed: 'Failed' };
const STATUS_COLOR: Record<BranchStatus, string> = { running: 'var(--working)', quiet: 'var(--waiting)', waiting: 'var(--waiting)', done: 'var(--done)', failed: 'var(--stale)' };
const LEAF_TINT: Record<LeafKind, string> = {
  read: 'var(--text)', edit: 'var(--done)', search: 'var(--waiting)', run: 'var(--text-3)', web: 'var(--stream)', browser: 'var(--main)', agent: 'var(--working)', other: 'var(--text-2)',
};
const leafFill = (engine: string, kind: LeafKind) => `color-mix(in srgb, ${engine} 68%, ${LEAF_TINT[kind]})`;
const LEAF_PATH = 'M0 0C0.9 -1.1 2.6 -1.25 4 0C2.6 1.25 0.9 1.1 0 0Z';
// The zoom controls and minimap live in a rail beside the canvas, so they never sit over a label or tip.
const MINIMAP = { w: 32, h: 160 };
const MIN_ZOOM = 0.4, MAX_ZOOM = 3, MIN_FIT = 0.08;
const KEY_PAN = 64;
const REVEAL_MARGIN = 56;
const USER_HOLD_MS = 8000;

interface View { k: number; tx: number; ty: number }

function useMeasure() {
  const ctx = useRef<CanvasRenderingContext2D | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => { document.fonts?.ready.then(() => setFontsReady(true)); }, []);
  return useMemo(() => {
    void fontsReady;
    if (!ctx.current) ctx.current = document.createElement('canvas').getContext('2d');
    const c = ctx.current;
    return (text: string, px: number) => {
      if (!c) return text.length * px * 0.56;
      c.font = `${px === NAME_PX ? 500 : 400} ${px}px Inter, system-ui, sans-serif`;
      return c.measureText(text).width;
    };
  }, [fontsReady]);
}

const fullName = (b: Branch) => (b.task ? `${b.name}: ${b.task}` : b.name);
const treeItemLabel = (b: Branch, duration: number) => `${fullName(b)}, ${STATUS_WORD[b.status].toLowerCase()}, ${shortAge(duration)}, ${metaText(b)}`;

const leafCount = (b: Branch) => b.leaves.map(g => {
  const word = LEAF_LABEL[g.kind].toLowerCase();
  return `${g.count} ${g.count === 1 ? word.replace(/(ch|sh)es$/, '$1').replace(/s$/, '') : word}`;
}).join(', ');

function Ornament({ status, x, y, pulse }: { status: BranchStatus; x: number; y: number; pulse: boolean }) {
  const color = STATUS_COLOR[status];
  if (status === 'done') return <g transform={`translate(${x} ${y})`} fill={color}>
    {[0, 72, 144, 216, 288].map(r => <circle key={r} cx="0" cy="-3" r="2.1" transform={`rotate(${r})`} />)}
    <circle r="1.3" fill="var(--bg)" fillOpacity="0.9" />
  </g>;
  if (status === 'failed') return <g transform={`translate(${x} ${y})`}>
    <circle r="3.6" fill={color} />
    <circle cx="-1" cy="-1.2" r="1" fill="var(--bg)" fillOpacity="0.5" />
  </g>;
  return <g transform={`translate(${x} ${y})`}>
    {status === 'running' && (pulse
      ? <motion.circle r="6" fill={color} initial={{ opacity: 0.3, scale: 1 }} animate={{ opacity: [0.32, 0.1, 0.32], scale: [1, 1.5, 1] }} transition={{ duration: 2.8, ease: 'easeInOut', repeat: Infinity }} />
      : <circle r="7" fill={color} fillOpacity="0.22" />)}
    <circle r="3.2" fill={color} />
    {status !== 'running' && <circle r="5" fill="none" stroke={color} strokeOpacity="0.4" />}
  </g>;
}

const Leaf = memo(function Leaf({ leaf, fill, grow }: { leaf: LeafLayout; fill: string; grow: boolean }) {
  const transform = `translate(${leaf.x.toFixed(1)} ${leaf.y.toFixed(1)}) rotate(${leaf.angle.toFixed(0)}) scale(${(leaf.size / 4).toFixed(2)})`;
  return <motion.g transform={transform} initial={grow ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: 0.5, ease: leafEase }}>
    <path d={LEAF_PATH} fill={fill} fillOpacity="0.85" />
    <path d="M0.4 0H3.4" stroke="var(--bg)" strokeOpacity="0.45" strokeWidth="0.35" />
  </motion.g>;
});

interface BranchViewProps {
  branch: Branch;
  layout: BranchLayout;
  selected: boolean;
  focused: boolean;
  pulse: boolean;
  fresh: boolean;
  growLeaves: boolean;
  duration: number;
  onSettle: (id: string) => void;
  onHover: (id: string | null) => void;
  onFocus: (id: string | null) => void;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
  describedBy?: string;
  /** The tree's one Tab stop (roving tabindex). */
  tabStop: boolean;
  pos: number;
  size: number;
}

const leavesSig = (b: Branch) => b.leaves.map(g => `${g.kind}:${g.count}:${g.first}:${g.last}`).join(',');
/** buildTree returns fresh objects every tick; two branches are the same for drawing when these fields match. */
const sameBranch = (a: Branch, b: Branch) => a === b || (a.id === b.id && a.name === b.name && a.task === b.task && a.agentType === b.agentType && a.engine === b.engine
  && a.modelLabel === b.modelLabel && a.start === b.start && a.end === b.end && a.tokens === b.tokens && a.status === b.status
  && a.step === b.step && a.result === b.result && a.children.length === b.children.length && leavesSig(a) === leavesSig(b));

const BranchView = memo(function BranchView({ branch, layout, selected, focused, pulse, fresh, growLeaves, duration, onSettle, onHover, onFocus, onSelect, onOpen, describedBy, tabStop, pos, size }: BranchViewProps) {
  const maskId = useId();
  const engine = ENGINE_COLOR[branch.engine];
  const { label } = layout;
  const meta = metaText(branch);
  const fill = selected ? `color-mix(in srgb, ${engine} 78%, var(--text))` : engine;
  const textX = label.anchor === 'start' ? LABEL_PAD : label.w - LABEL_PAD;
  const smallY = LABEL_PAD + label.name.length * NAME_LH + META_LH - 3;
  return <g data-branch-id={branch.id} tabIndex={tabStop ? 0 : -1} role="treeitem" aria-label={treeItemLabel(branch, duration)} aria-describedby={describedBy}
    aria-level={branch.depth + 1} aria-posinset={pos} aria-setsize={size} aria-selected={selected}
    className="cursor-pointer" style={{ outline: 'none' }}
    onPointerEnter={() => onHover(branch.id)} onPointerLeave={() => onHover(null)} onFocus={() => onFocus(branch.id)} onBlur={() => onFocus(null)}
    onClick={e => { e.stopPropagation(); onSelect(branch.id); onOpen(branch.id); }}>
    {fresh && <mask id={maskId} maskUnits="userSpaceOnUse" x={layout.box.x - 20} y={layout.box.y - 20} width={layout.box.w + 40} height={layout.box.h + 40}>
      <motion.path d={layout.centre} fill="none" stroke="#fff" strokeWidth={layout.thick + 18} strokeLinecap="round"
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7, ease: leafEase }} onAnimationComplete={() => onSettle(branch.id)} />
    </mask>}
    <g mask={fresh ? `url(#${maskId})` : undefined}>
      <path d={layout.centre} fill="none" stroke={engine} strokeOpacity={selected ? 0.3 : 0.16} strokeWidth={layout.thick + 5} strokeLinecap="round" />
      <path d={layout.outline} fill={fill} />
      {layout.leaves.map((leaf, i) => <Leaf key={i} leaf={leaf} fill={leafFill(engine, leaf.kind)} grow={growLeaves && !fresh} />)}
      <Ornament status={branch.status} x={layout.tip.x} y={layout.tip.y} pulse={pulse} />
    </g>
    <path d={layout.centre} fill="none" stroke="transparent" strokeWidth={Math.max(14, layout.thick + 10)} strokeLinecap="round" />
    <g data-tree-label transform={`translate(${label.x} ${label.y})`}>
      {meta.includes(USAGE_MISSING) && <title>{USAGE_MISSING_WHY}</title>}
      <rect width={label.w} height={label.h} fill="none" pointerEvents="none" />
      {focused && <rect x="-3" y="-3" width={label.w + 6} height={label.h + 6} rx="5" fill="none" stroke="var(--focus-ring)" strokeWidth="1.5" />}
      <text x={textX} y={LABEL_PAD + NAME_LH - 3} textAnchor={label.anchor} fontSize={NAME_PX} fontWeight={500} fill={selected ? 'var(--text)' : 'var(--text-2)'}>
        {label.name.map((line, i) => <tspan key={i} x={textX} dy={i ? NAME_LH : 0}>{line}</tspan>)}
      </text>
      {label.task.length > 0 && <text x={textX} y={smallY} textAnchor={label.anchor} fontSize={META_PX} fill="var(--text-2)">{label.task[0]}</text>}
      <text x={textX} y={smallY + label.task.length * META_LH} textAnchor={label.anchor} fontSize={META_PX} fill="var(--text-3)">
        {label.meta.map((line, i) => <tspan key={i} x={textX} dy={i ? META_LH : 0}>{line}</tspan>)}
      </text>
    </g>
  </g>;
}, (a, b) => sameBranch(a.branch, b.branch) && a.layout === b.layout && a.selected === b.selected && a.focused === b.focused && a.pulse === b.pulse
  && a.fresh === b.fresh && a.growLeaves === b.growLeaves && a.duration === b.duration && a.onSettle === b.onSettle && a.onHover === b.onHover
  && a.onFocus === b.onFocus && a.onSelect === b.onSelect && a.onOpen === b.onOpen && a.describedBy === b.describedBy
  && a.tabStop === b.tabStop && a.pos === b.pos && a.size === b.size);

interface HoverCardProps { id: string; branch: Branch; duration: number; x: number; y: number; width: number; side: 1 | -1; onHover: (id: string | null) => void }

function HoverCard({ id, branch, duration, x, y, width, side, onHover }: HoverCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const cw = Math.min(240, width - 16);
  // Placed again whenever the card or the canvas changes size, so new text never leaves a stale height behind.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const parentH = el.parentElement?.clientHeight ?? 400;
      // Sit on the trunk side of the tip and just below it, so the card covers the branch, never its label.
      const left = Math.max(8, Math.min(width - cw - 8, side === 1 ? x - 14 - cw : x + 14));
      const top = Math.max(8, Math.min(parentH - el.offsetHeight - 8, y + 12));
      setPos(p => (p?.left === left && p.top === top ? p : { left, top }));
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [x, y, width, cw, side]);
  const meta = metaText(branch);
  const detail = branch.status === 'done' || branch.status === 'failed' ? branch.result?.slice(0, 140) : branch.step;
  // Hoverable so the pointer can travel onto the card and read it (WCAG 1.4.13); Escape dismisses it from the canvas.
  return <motion.div ref={ref} id={id} role="tooltip" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.12 }}
    onPointerEnter={() => onHover(branch.id)} onPointerLeave={() => onHover(null)}
    className="absolute z-10 flex max-h-[calc(100%_-_16px)] flex-col rounded-[8px] border border-border bg-raised px-3 py-2 text-[12px] leading-4 text-text-2 shadow-[var(--shadow)] [overflow-wrap:anywhere]"
    style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden', width: cw, borderLeft: `2px solid ${ENGINE_COLOR[branch.engine]}` }}>
    <div className="flex shrink-0 items-baseline justify-between gap-2">
      <span className="min-w-0 font-medium text-[13px] leading-[18px] text-text">{branch.name}</span>
      <span className="shrink-0 tabular-nums text-text-3">{shortAge(duration)}</span>
    </div>
    {/* A long task scrolls inside the card, so the card never outgrows the canvas. */}
    {branch.task && <div data-card-scroll className="min-h-0 overflow-y-auto text-text">{branch.task}</div>}
    <div className="shrink-0" style={{ color: ENGINE_COLOR[branch.engine] }}>{meta} <span className="text-text-3">· {branch.agentType}</span></div>
    <div className="mt-1 shrink-0" title={meta.includes(USAGE_MISSING) ? USAGE_MISSING_WHY : undefined}>{STATUS_WORD[branch.status]}</div>
    {branch.leaves.length > 0 && <div className="shrink-0 text-text-3">{leafCount(branch)}</div>}
    {detail && <div className="mt-1 shrink-0 text-text-3">{branch.status === 'running' || branch.status === 'quiet' ? `Now ${detail}` : detail}</div>}
  </motion.div>;
}

function Minimap({ layout, tree, view, size, onMove }: { layout: TreeLayout; tree: CanopyTree; view: View; size: { w: number; h: number }; onMove: (cx: number, cy: number) => void }) {
  const inner = { w: MINIMAP.w - 8, h: MINIMAP.h - 8 };
  const m = Math.min(inner.w / layout.width, inner.h / layout.height);
  const ox = 4 + (inner.w - layout.width * m) / 2, oy = 4 + (inner.h - layout.height * m) / 2;
  const toMini = (x: number, y: number) => [ox + (x + layout.width / 2) * m, oy + y * m] as const;
  const vx = (-view.tx) / view.k, vy = (-view.ty) / view.k;
  const [rx, ry] = toMini(vx, vy);
  const dragging = useRef(false);
  const moveTo = (e: ReactPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onMove((e.clientX - r.left - ox) / m - layout.width / 2, (e.clientY - r.top - oy) / m);
  };
  return <svg width={MINIMAP.w} height={MINIMAP.h} aria-hidden="true" className="shrink-0 cursor-pointer rounded-[6px] border border-border bg-[var(--bg)] touch-none"
    onPointerDown={e => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); moveTo(e); }}
    onPointerMove={e => { if (dragging.current) moveTo(e); }} onPointerUp={() => { dragging.current = false; }}>
    <line x1={toMini(0, layout.trunk.top)[0]} y1={toMini(0, layout.trunk.top)[1]} x2={toMini(0, layout.trunk.bottom)[0]} y2={toMini(0, layout.trunk.bottom)[1]} stroke="var(--text-3)" strokeWidth="1" />
    {layout.branches.map(b => {
      const [x1, y1] = toMini(b.origin.x, b.origin.y), [x2, y2] = toMini(b.tip.x, b.tip.y);
      return <line key={b.id} x1={x1} y1={y1} x2={x2} y2={y2} stroke={ENGINE_COLOR[tree.byId.get(b.id)!.engine]} strokeWidth="1" strokeOpacity="0.9" />;
    })}
    <rect x={rx} y={ry} width={Math.max(4, size.w / view.k * m)} height={Math.max(4, size.h / view.k * m)} fill="var(--text)" fillOpacity="0.08" stroke="var(--text-2)" strokeWidth="1" rx="1" />
  </svg>;
}

export function TreeArt({ tree, now, replaying, follow, reduced, selected, onSelect, onOpen }: TreeArtProps) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const gradientId = useId();
  const measure = useMeasure();
  const [size, setSize] = useState({ w: 400, h: 600 });
  const sized = useRef(false); // the size above is a placeholder until the host is measured; follow waits for it
  const [view, setView] = useState<View>({ k: 1, tx: 200, ty: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [hover, setHoverNow] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const cardId = useId();
  const hoverTimer = useRef(0);
  const hoverRef = useRef<string | null>(null);
  // Leaving a branch waits a beat so the pointer can cross onto the hover card, and crossing another branch on the
  // way only switches the card if the pointer stays there; the first hover and the card itself react at once.
  const setHover = useCallback((id: string | null) => {
    window.clearTimeout(hoverTimer.current);
    const commit = () => { hoverRef.current = id; setHoverNow(id); if (id) setDismissed(null); };
    if (id === null) hoverTimer.current = window.setTimeout(commit, 160);
    else if (hoverRef.current && hoverRef.current !== id) hoverTimer.current = window.setTimeout(commit, 120);
    else commit();
  }, []);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  const anim = useRef<AnimationPlaybackControls | null>(null);
  const stopAnim = useCallback(() => { anim.current?.stop(); anim.current = null; }, []);
  useEffect(() => stopAnim, [stopAnim]);
  const lastUser = useRef(0);
  const mounted = useRef(false);
  const settled = useRef<Set<string>>(new Set());
  const [, bump] = useState(0);
  const sessionRef = useRef(tree.sessionKey);

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) { sized.current = true; setSize(s => (s.w === Math.round(width) && s.h === Math.round(height) ? s : { w: Math.round(width), h: Math.round(height) })); }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // buildTree returns new objects every tick, so the layout is keyed on the geometry that feeds it; a live tree
  // (something still running) grows its open branches, which is only worth relaying out every few seconds.
  const live = tree.trunk.status === 'running' || tree.branches.some(b => b.end === null);
  const geometry = [tree.sessionKey, tree.start, tree.end, live ? Math.floor(tree.at / 5000) : 0, tree.maxTokens, tree.trunk.status, leavesSig(tree.trunk),
    ...tree.branches.map(b => `${b.id}|${b.name}|${b.task}|${b.modelLabel}|${b.start}|${b.end}|${b.tokens}|${b.status}|${b.depth}|${b.children.join(' ')}|${leavesSig(b)}`)].join('\n');
  const treeRef = useRef(tree);
  treeRef.current = tree;
  const layout = useMemo(() => layoutTree(treeRef.current, { width: size.w, viewHeight: size.h, measure }), [geometry, size, measure]); // eslint-disable-line react-hooks/exhaustive-deps

  const fitTop = useCallback((): View => ({ k: 1, tx: size.w / 2, ty: 0 }), [size.w]);
  // Fit shows the whole tree, so it may go below the manual zoom floor; zooming back in then starts from where it is.
  const fitAll = useCallback((): View => {
    const k = Math.max(MIN_FIT, Math.min(1, size.w / layout.width, size.h / layout.height));
    return { k, tx: size.w / 2, ty: Math.max(0, (size.h - layout.height * k) / 2) };
  }, [size, layout.width, layout.height]);

  // First view, and again whenever the session changes or the panel is resized.
  useLayoutEffect(() => { setView(fitTop()); }, [fitTop]);
  useEffect(() => {
    if (sessionRef.current !== tree.sessionKey) { sessionRef.current = tree.sessionKey; settled.current = new Set(); setView(fitTop()); }
  }, [tree.sessionKey, fitTop]);
  useEffect(() => { mounted.current = true; for (const b of tree.branches) settled.current.add(b.id); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const clampZoom = (k: number, current: number) => Math.max(Math.min(MIN_ZOOM, current), Math.min(MAX_ZOOM, k));
  const zoomAt = useCallback((factor: number, px: number, py: number) => {
    lastUser.current = Date.now();
    stopAnim();
    setView(v => {
      const k = clampZoom(v.k * factor, v.k);
      const r = k / v.k;
      return { k, tx: px - (px - v.tx) * r, ty: py - (py - v.ty) * r };
    });
  }, [stopAnim]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('[data-card-scroll]')) return; // the card's task scrolls instead of zooming
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; dist: number; k: number; tap: boolean } | null>(null);
  // The drag baseline is the view and pointer positions at the last change in pointer count, so a finger lifting
  // after a pinch (or a second finger landing) continues from where the view is instead of snapping.
  const rebase = (tap: boolean) => {
    const pts = [...pointers.current.values()];
    const v = viewRef.current;
    const mid = pts.length === 2 ? { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 } : pts[0];
    drag.current = { x: mid.x, y: mid.y, tx: v.tx, ty: v.ty, k: v.k, tap, dist: pts.length === 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0 };
  };
  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const target = e.target as Element;
    if (target.closest('[data-branch-id]')) return;
    stopAnim();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture(e.pointerId);
    rebase(pointers.current.size === 1);
  };
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!drag.current || !pointers.current.has(e.pointerId)) return;
    const r = e.currentTarget.getBoundingClientRect();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = drag.current;
    const pts = [...pointers.current.values()];
    lastUser.current = Date.now();
    if (pts.length === 2 && d.dist) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const cx = (pts[0].x + pts[1].x) / 2 - r.left, cy = (pts[0].y + pts[1].y) / 2 - r.top;
      const k = clampZoom(d.k * dist / d.dist, d.k);
      setView({ k, tx: cx - (cx - d.tx) * (k / d.k), ty: cy - (cy - d.ty) * (k / d.k) });
      return;
    }
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 3) d.tap = false;
    setView({ k: d.k, tx: d.tx + e.clientX - d.x, ty: d.ty + e.clientY - d.y });
  };
  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size) { rebase(false); return; }
    drag.current = null;
    bump(n => n + 1); // re-render so the cursor stops grabbing once the drag ends
    // A tap on empty space (no drag at any point) clears the selection.
    if (d?.tap && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) onSelect(null);
  };

  const panTo = useCallback((target: Partial<View>, smooth: boolean) => {
    stopAnim();
    const from = viewRef.current;
    const to = { ...from, ...target };
    if (!smooth) { setView(to); return; }
    anim.current = animate(0, 1, {
      duration: 0.6, ease: leafEase,
      onUpdate: t => setView({ k: from.k + (to.k - from.k) * t, tx: from.tx + (to.tx - from.tx) * t, ty: from.ty + (to.ty - from.ty) * t }),
      onComplete: () => { anim.current = null; },
    });
  }, [stopAnim]);

  /** Pans the view the least amount that brings a world rect (a label and its focus ring) inside the margin, keeping the zoom. */
  const reveal = useCallback((r: { x: number; y: number; w: number; h: number }, smooth: boolean) => {
    const v = viewRef.current, m = REVEAL_MARGIN;
    // Least shift that fits [a, b] into [m, len - m]; a rect larger than the room keeps its start in view.
    const fit = (a: number, b: number, len: number) => (a < m ? m - a : b > len - m ? Math.max(len - m - b, m - a) : 0);
    // When the whole width fits, the trunk stays centred so no label is pushed past a tile edge.
    const dx = layout.width * v.k <= size.w ? size.w / 2 - v.tx : fit(v.tx + r.x * v.k, v.tx + (r.x + r.w) * v.k, size.w);
    const dy = fit(v.ty + r.y * v.k, v.ty + (r.y + r.h) * v.k, size.h);
    if (dx || dy) panTo({ tx: v.tx + dx, ty: v.ty + dy }, smooth);
  }, [size, panTo, layout.width]);

  // Follow: keep the newest running tip in view unless the user just moved the view.
  const newestRunning = useMemo(() => tree.branches.filter(b => b.status === 'running' || b.status === 'waiting' || b.status === 'quiet').sort((a, b) => b.start - a.start)[0]?.id ?? null, [tree]);
  const followed = useRef('');
  useEffect(() => {
    if (!follow || !newestRunning || replaying || !sized.current) return;
    const tip = layout.byId.get(newestRunning)?.tip;
    if (!tip) return;
    const key = `${newestRunning}:${tip.x.toFixed(1)}:${tip.y.toFixed(1)}`;
    if (key === followed.current) return; // the tip did not move; a tick alone never pans
    followed.current = key;
    if (Date.now() - lastUser.current < USER_HOLD_MS) return;
    const v = viewRef.current;
    const sy = v.ty + tip.y * v.k, sx = v.tx + tip.x * v.k;
    const margin = REVEAL_MARGIN;
    if (sy >= margin && sy <= size.h - margin && sx >= margin && sx <= size.w - margin) return;
    // Centre on the tip itself, unless the whole width fits: then the trunk stays centred so no label leaves the panel.
    panTo({ ty: size.h * 0.4 - tip.y * v.k, tx: layout.width * v.k <= size.w ? size.w / 2 : size.w / 2 - tip.x * v.k }, !reduced);
  }, [follow, newestRunning, layout, size, replaying, reduced, panTo]);

  // Roving tabindex: the last focused branch is the tree's one Tab stop (the trunk until then). From the canvas, Enter
  // steps into it; in the tree, Up/Down walk tree order, Right goes to the first child, Left to the parent, Home/End to the ends.
  // Keyboard focus pans the view so focus never lands offscreen.
  const [active, setActive] = useState(tree.trunk.id);
  const tabStop = layout.byId.has(active) ? active : tree.trunk.id;
  // The active branch's ancestors from the last tree that still held it, and the treeitem that holds focus (cleared
  // when focus moves away, kept when its element is removed from under it).
  const activeAncestors = useRef<string[]>([]);
  if (tree.byId.has(active)) activeAncestors.current = ancestorsOf(tree, active);
  const lastFocus = useRef<string | null>(null);
  const focusItem = useCallback((id: string | null | undefined) => {
    if (id) svgRef.current?.querySelector<SVGGElement>(`[data-branch-id="${CSS.escape(id)}"]`)?.focus();
  }, []);
  // When the active branch leaves the layout in a live update, the Tab stop, and focus if the tree held it, move to
  // its nearest remaining ancestor or the trunk instead of dropping to the page.
  useLayoutEffect(() => {
    if (active === tree.trunk.id || layout.byId.has(active)) return;
    const to = focusFallback(activeAncestors.current, layout.byId, tree.trunk.id);
    setActive(to);
    const now = document.activeElement;
    if (lastFocus.current === active && (!now || now === document.body)) focusItem(to);
  }, [layout, active, tree.trunk.id, focusItem]);
  const onTreeBlur = (e: ReactFocusEvent<SVGSVGElement>) => {
    const el = e.target, id = el.getAttribute('data-branch-id');
    // A blur from an element still in place is the user moving on; one from a removed element is the case above.
    queueMicrotask(() => { if (el.isConnected && lastFocus.current === id) lastFocus.current = null; });
  };
  const onBranchFocus = useCallback((id: string | null) => {
    setFocused(id);
    setDismissed(null);
    if (!id) return;
    lastFocus.current = id;
    setActive(id);
    lastUser.current = Date.now(); // moving focus is navigation; follow must not pull the view away
    const l = layout.byId.get(id);
    const ring = 4; // the focus ring's outset around the label
    reveal(l ? { x: Math.min(l.tip.x, l.label.x) - ring, y: l.label.y - ring, w: Math.max(l.tip.x, l.label.x + l.label.w) - Math.min(l.tip.x, l.label.x) + 2 * ring, h: l.label.h + 2 * ring }
      : { x: 0, y: layout.trunk.top + REVEAL_MARGIN, w: 0, h: 0 }, !reduced);
  }, [layout, reveal, reduced]);
  const panBy = (dx: number, dy: number, smooth: boolean) => {
    lastUser.current = Date.now();
    const v = viewRef.current;
    panTo({ tx: v.tx + dx, ty: v.ty + dy }, smooth && !reduced);
  };
  const shownId = hover ?? focused;
  const shown = shownId && shownId !== dismissed ? shownId : null;
  const onCanvasKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const branchId = (e.target as Element).closest('[data-branch-id]')?.getAttribute('data-branch-id') ?? null;
    if (!branchId && e.target !== e.currentTarget) return; // the zoom buttons keep their own keys
    const at = branchId ? layout.order.indexOf(branchId) : -1;
    const branch = branchId ? tree.byId.get(branchId) : undefined;
    if (e.key === 'Escape') {
      // Only an Escape that closed something stops here; otherwise it travels on and closes the sheet.
      if (shown) setDismissed(shown);
      else if (selected || branchId) { onSelect(null); if (branchId) host.current?.focus(); }
      else return;
    }
    else if (e.key === '+' || e.key === '=') zoomAt(1.25, size.w / 2, size.h / 2);
    else if (e.key === '-') zoomAt(0.8, size.w / 2, size.h / 2);
    else if (e.key === '0') { lastUser.current = Date.now(); panTo(fitAll(), !reduced); }
    else if (e.key === 'Enter' || e.key === ' ') { if (branchId) { onSelect(branchId); onOpen(branchId); } else focusItem(tabStop); }
    else if (branch && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) focusItem(layout.order[at + (e.key === 'ArrowDown' ? 1 : -1)]);
    else if (branch && e.key === 'ArrowRight') { if (branch.children.length) focusItem(layout.order[at + 1]); }
    else if (branch && e.key === 'ArrowLeft') focusItem(branch.parentId);
    else if (branch && e.key === 'Home') focusItem(layout.order[0]);
    else if (branch && e.key === 'End') focusItem(layout.order.at(-1));
    else if (e.key === 'ArrowDown') panBy(0, -KEY_PAN, false);
    else if (e.key === 'ArrowUp') panBy(0, KEY_PAN, false);
    else if (e.key === 'ArrowLeft') panBy(KEY_PAN, 0, false);
    else if (e.key === 'ArrowRight') panBy(-KEY_PAN, 0, false);
    else if (e.key === 'PageUp') panBy(0, size.h * 0.8, true);
    else if (e.key === 'PageDown') panBy(0, -size.h * 0.8, true);
    else return;
    e.preventDefault();
  };

  const settle = useCallback((id: string) => { settled.current.add(id); bump(n => n + 1); }, []);
  const animated = !reduced && !replaying;
  const duration = (b: Branch) => Math.max(0, (b.end ?? Math.min(now, tree.at)) - b.start);
  const shownBranch = shown ? tree.byId.get(shown) : undefined;
  const shownLayout = shown ? layout.byId.get(shown) : undefined;
  const tooTall = layout.height * view.k > size.h || layout.width * view.k > size.w;
  const trunk = tree.trunk;
  const trunkFocused = focused === trunk.id;
  // A chat with no workers is a sapling: a short trunk from the base with a bud, and the message in the clear air above it.
  const sapling = !tree.branches.length;
  const { bottom: trunkBottom } = layout.trunk;
  const trunkTop = sapling ? trunkBottom - Math.min(220, (trunkBottom - layout.trunk.top) * 0.42) : layout.trunk.top;
  const trunkScale = (trunkBottom - trunkTop) / Math.max(1, trunkBottom - layout.trunk.top);
  const trunkLeafY = (y: number) => trunkTop + (y - layout.trunk.top) * trunkScale;
  const trunkLive = trunk.status === 'running' || trunk.status === 'waiting' || trunk.status === 'quiet';

  return <div ref={host} tabIndex={0} role="group" aria-label="Worker tree canvas. Arrow keys and Page Up or Page Down pan, plus and minus zoom, 0 fits. Enter or Tab moves into the workers."
    className="flex h-full w-full select-none overflow-hidden bg-[var(--bg)] outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
    onKeyDown={onCanvasKey}>
    <div ref={canvas} className="relative min-w-0 flex-1 overflow-hidden">
      <svg ref={svgRef} role="tree" aria-label="Workers" width={size.w} height={size.h} className="block touch-none" style={{ cursor: drag.current ? 'grabbing' : 'default' }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onBlur={onTreeBlur}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: 'color-mix(in srgb, var(--text-3) 85%, var(--bg))' }} />
            <stop offset="1" style={{ stopColor: 'color-mix(in srgb, var(--text-3) 38%, var(--bg))' }} />
          </linearGradient>
        </defs>
        <g role="none" transform={`translate(${view.tx} ${view.ty}) scale(${view.k})`}>
          <g data-branch-id={trunk.id} tabIndex={tabStop === trunk.id ? 0 : -1} role="treeitem" aria-label={treeItemLabel(trunk, duration(trunk))} aria-describedby={shown === trunk.id ? cardId : undefined}
            aria-level={1} aria-posinset={1} aria-setsize={1} aria-selected={selected === trunk.id}
            className="cursor-pointer" style={{ outline: 'none' }}
            onPointerEnter={() => setHover(trunk.id)} onPointerLeave={() => setHover(null)} onFocus={() => onBranchFocus(trunk.id)} onBlur={() => onBranchFocus(null)}
            onClick={e => { e.stopPropagation(); onSelect(trunk.id); onOpen(trunk.id); }}>
            <path d={`M-1.6 ${trunkTop + 4} L1.6 ${trunkTop + 4} L3.4 ${trunkBottom} L-3.4 ${trunkBottom} Z`} fill={`url(#${gradientId})`} />
            <path d={`M-1.6 ${trunkTop + 4} L1.6 ${trunkTop + 4} L3.4 ${trunkBottom} L-3.4 ${trunkBottom} Z`} fill="none" stroke="var(--text-3)" strokeOpacity="0.12" strokeWidth="6" />
            <path d={`M0 ${trunkTop} V${trunkBottom}`} stroke="transparent" strokeWidth="16" fill="none" />
            {layout.trunk.leaves.map((leaf, i) => <Leaf key={i} leaf={sapling ? { ...leaf, y: trunkLeafY(leaf.y) } : leaf} fill={leafFill(ENGINE_COLOR[trunk.engine], leaf.kind)} grow={mounted.current && animated} />)}
            {trunkLive && <Ornament status={trunk.status} x={0} y={trunkTop + 2} pulse={animated} />}
            {sapling && !trunkLive && <g transform={`translate(0 ${trunkTop + 1}) scale(1.4)`}>
              <path d="M0 2C-4 -1 -4 -6 0 -8C4 -6 4 -1 0 2Z" fill="var(--done)" fillOpacity="0.75" />
              <path d="M0 1V-6" stroke="var(--bg)" strokeOpacity="0.45" strokeWidth="0.6" />
            </g>}
            {trunkFocused && <rect x="-8" y={trunkTop - 6} width="16" height={trunkBottom - trunkTop + 12} rx="6" fill="none" stroke="var(--focus-ring)" strokeWidth="1.5" />}
          </g>
          {/* Treeitems sit in the DOM in the preorder the arrow keys walk: trunk first, then depth first. */}
          {layout.order.map(id => {
            const l = layout.byId.get(id);
            if (!l) return null;
            const b = tree.byId.get(id)!;
            const fresh = animated && mounted.current && !settled.current.has(l.id);
            const sib = layout.siblings.get(l.id);
            return <BranchView tabStop={tabStop === l.id} pos={sib?.pos ?? 1} size={sib?.size ?? 1} key={l.id} branch={b} layout={l} selected={selected === l.id} focused={focused === l.id} pulse={animated}
              fresh={fresh} growLeaves={animated && mounted.current} duration={duration(b)} onSettle={settle}
              onHover={setHover} onFocus={onBranchFocus} onSelect={onSelect} onOpen={onOpen} describedBy={shown === l.id ? cardId : undefined} />;
          })}
        </g>
      </svg>
      {sapling && <div className="pointer-events-none absolute left-1/2 w-[min(240px,calc(100%-48px))] -translate-x-1/2 rounded-[8px] border border-border bg-raised px-4 py-3 text-center"
        style={{ top: Math.max(8, view.ty + trunkTop * view.k - 128) }}>
        <p className="m-0 text-[13px] font-medium leading-[18px] text-text">No workers yet</p>
        <p className="m-0 mt-1 text-[12px] leading-4 text-text-3">Branches grow here when this chat sends one.</p>
      </div>}
      {shownBranch && shownLayout && <HoverCard id={cardId} branch={shownBranch} duration={duration(shownBranch)} width={size.w} side={shownLayout.side} onHover={setHover}
        x={view.tx + shownLayout.tip.x * view.k} y={view.ty + shownLayout.tip.y * view.k} />}
      {shownBranch && shown === trunk.id && <HoverCard id={cardId} branch={trunk} duration={duration(trunk)} width={size.w} side={1} onHover={setHover} x={view.tx} y={view.ty + (trunkTop + PAD_TOP) * view.k} />}
    </div>
    <div className="flex w-10 shrink-0 flex-col items-center justify-between gap-2 border-l border-border py-2">
      <div className="flex flex-col gap-1">
        <button type="button" aria-label="Zoom in" title="Zoom in (+)" className={`${smallButton} h-7 w-7`} onClick={() => zoomAt(1.25, size.w / 2, size.h / 2)}><Plus size={14} /></button>
        <button type="button" aria-label="Zoom out" title="Zoom out (-)" className={`${smallButton} h-7 w-7`} onClick={() => zoomAt(0.8, size.w / 2, size.h / 2)}><Minus size={14} /></button>
        <button type="button" aria-label="Fit the whole tree" title="Fit (0)" className={`${smallButton} h-7 w-7`} onClick={() => { lastUser.current = Date.now(); panTo(fitAll(), !reduced); }}><Maximize2 size={14} /></button>
      </div>
      {tooTall && <Minimap layout={layout} tree={tree} view={view} size={size}
        onMove={(cx, cy) => { lastUser.current = Date.now(); stopAnim(); setView(v => ({ ...v, tx: size.w / 2 - cx * v.k, ty: size.h / 2 - cy * v.k })); }} />}
    </div>
  </div>;
}
