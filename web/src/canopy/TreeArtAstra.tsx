import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { motion } from 'motion/react';
import { Maximize, Minus, Plus } from 'lucide-react';
import { leafEase } from '../ui/motion';
import { ENGINE_COLOR } from './Legend';
import { plainText, shortAge, tokensLabel } from './live';
import { LEAF_LABEL, type Branch, type LeafKind, type TreeEngine } from './treeModel';
import type { TreeArtProps } from './treeArtProps';
import { bound, layoutAstra, twigPoint, type Point, type Twig } from './treeArtAstraLayout';

type Camera = { x: number; y: number; k: number };
type Leaf = { key: string; kind: LeafKind; point: Point; angle: number; size: number; color: string };
const STATUS = { running: 'Working', done: 'Returned', failed: 'Failed', waiting: 'Waiting for you', quiet: 'Quiet' };
const BRANCH_COLOR: Record<TreeEngine, string> = { ...ENGINE_COLOR, cursor: 'var(--text-2)', grok: 'var(--stream, var(--working))' };
const STATUS_COLOR = { running: 'var(--working)', done: 'var(--done)', failed: 'var(--stale)', waiting: 'var(--waiting)', quiet: 'var(--waiting)' };
const LEAF_WIDTH: Record<LeafKind, number> = { read: 2.2, edit: 3.3, search: 1.7, run: 2.6, web: 3.8, browser: 3.5, agent: 2.9, other: 2 };
const screenPoint = (point: Point, camera: Camera) => ({ x: point.x * camera.k + camera.x, y: point.y * camera.k + camera.y });

function Tip({ branch, point, animate }: { branch: Branch; point: Point; animate: boolean }) {
  const color = STATUS_COLOR[branch.status];
  return <g transform={`translate(${point.x} ${point.y})`} pointerEvents="none">
    {branch.status === 'done' ? <g fill={color}>
      {[0, 72, 144, 216, 288].map(angle => <ellipse key={angle} cx="0" cy="-3.4" rx="1.8" ry="3.4" transform={`rotate(${angle})`} />)}
      <circle r="1.6" fill="var(--bg)" />
    </g> : <>
      {branch.status === 'running' && <motion.circle r="9" fill={color}
        initial={animate ? { opacity: 0.08 } : false} animate={animate ? { opacity: [0.08, 0.25, 0.08] } : { opacity: 0.15 }}
        transition={animate ? { duration: 2.8, repeat: Infinity, ease: 'easeInOut' } : { duration: 0 }} />}
      <circle r={branch.status === 'failed' ? 4.2 : 3.6} fill={color} />
      <ellipse cx="-1" cy="-1.3" rx="1.3" ry="0.9" fill="var(--text)" opacity="0.4" />
      {branch.status === 'failed' && <path d="M0 -3.8q-1-3 1-4" fill="none" stroke={color} strokeWidth="1" />}
    </>}
  </g>;
}

export function TreeArtAstra({ tree, now, replaying, follow, reduced, selected, onSelect, onOpen }: TreeArtProps) {
  const panel = useRef<HTMLDivElement>(null);
  const canvas = useRef<SVGSVGElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<string, SVGGElement>());
  const [size, setSize] = useState({ width: 400, height: 700 });
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, k: 1 });
  const cameraRef = useRef(camera);
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [cardHeight, setCardHeight] = useState(190);
  const lastGesture = useRef(-Infinity);
  const frame = useRef(0);
  const pointers = useRef(new Map<number, Point>());
  const prefix = useId().replace(/:/g, '');
  const animate = !reduced && !replaying;
  const cutoff = replaying ? tree.at : now;
  const layout = useMemo(() => layoutAstra(tree, size.width, cutoff), [tree, size.width, cutoff]);

  const move = useCallback((next: Camera) => {
    cameraRef.current = next;
    setCamera(next);
  }, []);
  const manual = useCallback(() => {
    lastGesture.current = Date.now();
    cancelAnimationFrame(frame.current);
    setHovered(null);
  }, []);
  const zoom = useCallback((factor: number, point: Point) => {
    manual();
    const current = cameraRef.current;
    const k = bound(current.k * factor, 0.4, 3);
    move({ k, x: point.x - (point.x - current.x) * k / current.k, y: point.y - (point.y - current.y) * k / current.k });
  }, [manual, move]);
  const fitCamera = useCallback((whole: boolean): Camera => {
    const k = bound(Math.min(1, (size.width - 16) / (layout.maxX - layout.minX), whole ? (size.height - 94) / (layout.maxY - layout.minY) : 1), 0.4, 3);
    return { k, x: (size.width - (layout.minX + layout.maxX) * k) / 2, y: 54 - layout.minY * k };
  }, [layout, size]);

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const initialized = useRef('');
  useLayoutEffect(() => {
    const key = `${tree.sessionKey}:${size.width}:${size.height}`;
    if (initialized.current === key) return;
    initialized.current = key;
    cancelAnimationFrame(frame.current);
    move(fitCamera(false));
    setHovered(null);
    setFocused(null);
  }, [tree.sessionKey, size, fitCamera, move]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      zoom(Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.025 : 0.002)), { x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [zoom]);

  useEffect(() => {
    if (!follow || Date.now() - lastGesture.current < 8000) return;
    const newest = [...layout.branches].reverse().find(twig => twig.branch.status === 'running');
    if (!newest) return;
    const from = cameraRef.current;
    const tip = screenPoint(newest.tip, from);
    const x = bound(tip.x, 36, size.width - 36) - tip.x;
    const y = bound(tip.y, 130, Math.max(130, size.height - 150)) - tip.y;
    if (Math.abs(x) < 1 && Math.abs(y) < 1) return;
    cancelAnimationFrame(frame.current);
    const target = { ...from, x: from.x + x, y: from.y + y };
    if (!animate) { move(target); return; }
    const start = performance.now();
    const tick = (time: number) => {
      const t = bound((time - start) / 480, 0, 1);
      const ease = 1 - (1 - t) ** 4;
      move({ ...from, x: from.x + x * ease, y: from.y + y * ease });
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [layout, follow, animate, size, move]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const leaves = useMemo(() => {
    const result: Leaf[] = [];
    const groups = layout.branches.flatMap(twig => twig.branch.leaves.map(group => ({ twig, group })));
    const trunkTools = tree.trunk.tools;
    const trunkCount = Math.min(50, trunkTools.length);
    for (let i = 0; i < trunkCount; i++) {
      const tool = trunkTools[Math.floor(i * trunkTools.length / trunkCount)];
      result.push({ key: `trunk-${tool.ts}-${i}`, kind: tool.kind, point: { x: layout.center + (i % 2 ? 2 : -2), y: layout.timeY(tool.ts) }, angle: i % 2 ? -55 : -125, size: 4.5, color: 'var(--text-3)' });
    }
    // Round-robin allocation preserves small groups before adding dense clusters.
    for (let leaf = 0; leaf < 5 && result.length < 600; leaf++) {
      for (const { twig, group } of groups) {
        if (result.length >= 600) break;
        const count = Math.min(5, Math.ceil(Math.sqrt(group.count)));
        if (leaf >= count) continue;
        const end = twig.branch.end ?? cutoff;
        const time = group.first + (group.last - group.first) * (count === 1 ? 0.5 : leaf / (count - 1));
        const t = bound((time - twig.branch.start) / Math.max(1, end - twig.branch.start), 0.15, 0.87);
        const point = twigPoint(twig, bound(t + (leaf - (count - 1) / 2) * 0.018, 0.12, 0.9));
        const angle = (twig.side > 0 ? -28 : -152) + (leaf % 2 ? 38 : -36);
        result.push({ key: `${twig.branch.id}-${group.kind}-${leaf}`, kind: group.kind, point, angle, size: (5 + Math.min(2.5, Math.log2(group.count + 1))) * Math.max(0.65, 1 - (twig.branch.depth - 1) * 0.15), color: BRANCH_COLOR[twig.branch.engine] });
      }
    }
    return result;
  }, [layout, tree.trunk.tools, cutoff]);

  const mapScale = Math.min(80 / (layout.maxX - layout.minX), 104 / (layout.maxY - layout.minY));
  const mapX = (96 - (layout.maxX - layout.minX) * mapScale) / 2;
  const mapY = (120 - (layout.maxY - layout.minY) * mapScale) / 2;
  const overflow = (layout.maxY - layout.minY) * camera.k > size.height - 70 || (layout.maxX - layout.minX) * camera.k > size.width - 24;
  const active = focused ?? hovered;
  const activeTwig = layout.branches.find(twig => twig.branch.id === active);
  const activeBranch = active === tree.trunk.id ? tree.trunk : activeTwig?.branch;
  const activePoint = screenPoint(activeTwig?.tip ?? { x: layout.center, y: layout.base - 30 }, camera);
  useLayoutEffect(() => {
    if (!card.current) return;
    const observer = new ResizeObserver(([entry]) => setCardHeight(entry.contentRect.height + 24));
    observer.observe(card.current);
    return () => observer.disconnect();
  }, [activeBranch?.id]);

  const labels = useMemo(() => {
    const context = document.createElement('canvas').getContext('2d')!;
    const font = panel.current ? getComputedStyle(panel.current).fontFamily : 'sans-serif';
    return layout.branches.map(twig => {
      const name = twig.branch.name;
      const breaks = [...name.matchAll(/\s+/g)].map(match => match.index!);
      const middle = breaks.length ? breaks.reduce((a, b) => Math.abs(a - name.length / 2) < Math.abs(b - name.length / 2) ? a : b) : Math.ceil(name.length / 2);
      context.font = `500 11.5px ${font}`;
      const width = twig.label.width - 12;
      const lines = context.measureText(name).width <= width ? [name] : [name.slice(0, middle), name.slice(middle)];
      const nameSize = Math.min(11.5, ...lines.map(line => 11.5 * width / Math.max(1, context.measureText(line).width)));
      const detail = `${twig.branch.modelLabel} · ${tokensLabel(twig.branch.tokens)}`;
      context.font = `400 10px ${font}`;
      const detailSize = Math.min(10, 10 * width / Math.max(1, context.measureText(detail).width));
      return { id: twig.branch.id, ...twig.label, lines, nameSize, detail, detailSize };
    });
  }, [layout]);
  const labelScale = Math.min(1, camera.k);
  // Cull whole tags at the viewport boundary; every worker keeps its world-space tag.
  const visibleLabels = labels.filter(label => {
    const point = screenPoint(label, camera);
    const right = point.x + label.width * labelScale;
    const bottom = point.y + label.height * labelScale;
    return point.x >= 8 && right <= size.width - 8 && point.y >= 54 && bottom <= size.height - 12
      && !(overflow && right > size.width - 116 && bottom > size.height - 144);
  });

  const reveal = (twig: Twig) => {
    const current = cameraRef.current;
    const point = screenPoint(twig.label, current);
    const scale = Math.min(1, current.k);
    move({ ...current,
      x: current.x + bound(point.x, 12, size.width - twig.label.width * scale - 12) - point.x,
      y: current.y + bound(point.y, 64, Math.max(64, size.height - 156 - twig.label.height * scale)) - point.y });
  };
  const branchKey = (event: KeyboardEvent<SVGGElement>, branch: Branch) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(branch.id); }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      manual();
      const index = layout.branches.findIndex(twig => twig.branch.id === branch.id);
      const next = layout.branches[bound(index + (event.key === 'ArrowDown' ? 1 : -1), 0, layout.branches.length - 1)];
      if (next) { reveal(next); nodes.current.get(next.branch.id)?.focus({ preventScroll: true }); }
    }
  };
  const pointInCanvas = (event: PointerEvent<SVGSVGElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const panMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const before = [...pointers.current.values()];
    pointers.current.set(event.pointerId, pointInCanvas(event));
    const after = [...pointers.current.values()];
    const current = cameraRef.current;
    if (before.length === 2 && after.length === 2) {
      const middle = (points: Point[]) => ({ x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 });
      const distance = (points: Point[]) => Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
      const a = middle(before), b = middle(after);
      const k = bound(current.k * distance(after) / Math.max(1, distance(before)), 0.4, 3);
      move({ k, x: b.x - (a.x - current.x) * k / current.k, y: b.y - (a.y - current.y) * k / current.k });
    } else {
      move({ ...current, x: current.x + after[0].x - before[0].x, y: current.y + after[0].y - before[0].y });
    }
    manual();
  };
  const mapMove = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = layout.minX + bound(event.clientX - rect.left - mapX, 0, 96 - 2 * mapX) / mapScale;
    const y = layout.minY + bound(event.clientY - rect.top - mapY, 0, 120 - 2 * mapY) / mapScale;
    manual();
    move({ ...cameraRef.current, x: size.width / 2 - x * cameraRef.current.k, y: size.height / 2 - y * cameraRef.current.k });
  };
  const describe = (branch: Branch) => `${branch.name}, ${branch.modelLabel}, ${STATUS[branch.status]}, ${shortAge(Math.max(0, (branch.end ?? cutoff) - branch.start))}, ${tokensLabel(branch.tokens)}`;

  return <div data-tree-panel ref={panel} className="relative h-full min-h-0 w-full overflow-hidden" style={{ background: 'var(--bg)', isolation: 'isolate' }}>
    <svg ref={canvas} width="100%" height="100%" tabIndex={0} role="group" aria-label="Worker tree. Drag to pan, scroll to zoom. Plus and minus zoom, zero fits."
      className="block outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      style={{ touchAction: 'none' }}
      onKeyDown={event => {
        if (event.key === '+' || event.key === '=') { event.preventDefault(); zoom(1.2, { x: size.width / 2, y: size.height / 2 }); }
        if (event.key === '-') { event.preventDefault(); zoom(1 / 1.2, { x: size.width / 2, y: size.height / 2 }); }
        if (event.key === '0') { event.preventDefault(); manual(); move(fitCamera(true)); }
        if (event.key === 'Escape') { onSelect(null); setHovered(null); setFocused(null); canvas.current?.focus(); }
      }}
      onPointerDown={event => {
        if (event.button !== 0 || (event.target as Element).closest('[data-tree-branch]')) return;
        manual();
        pointers.current.set(event.pointerId, pointInCanvas(event));
        event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={panMove} onPointerUp={event => pointers.current.delete(event.pointerId)}
      onPointerCancel={event => pointers.current.delete(event.pointerId)} onLostPointerCapture={event => pointers.current.delete(event.pointerId)}>
      <defs>
        <linearGradient id={`${prefix}-trunk`} x1="0" y1="1" x2="0.8" y2="0">
          <stop stopColor="var(--text-3)" stopOpacity="0.5" /><stop offset="0.38" stopColor="var(--text-3)" stopOpacity="0.28" /><stop offset="1" stopColor="var(--text-3)" stopOpacity="0.12" />
        </linearGradient>
        <linearGradient id={`${prefix}-bark`}><stop stopColor="var(--text)" stopOpacity="0" /><stop offset="0.5" stopColor="var(--text)" stopOpacity="0.12" /><stop offset="1" stopColor="var(--text)" stopOpacity="0" /></linearGradient>
        <filter id={`${prefix}-glow`} x="-40%" y="-100%" width="180%" height="300%"><feGaussianBlur stdDeviation="3" /></filter>
      </defs>
      <g transform={`translate(${camera.x} ${camera.y}) scale(${camera.k})`}>
        <g data-tree-branch={tree.trunk.id} tabIndex={0} role="button" aria-label={describe(tree.trunk)}
          onClick={() => { onSelect(tree.trunk.id); onOpen(tree.trunk.id); }} onKeyDown={event => branchKey(event, tree.trunk)}
          onPointerEnter={() => setHovered(tree.trunk.id)} onPointerLeave={() => setHovered(null)}
          onFocus={() => setFocused(tree.trunk.id)} onBlur={() => setFocused(null)} style={{ outline: 'none', cursor: 'pointer' }}>
          <path d={`M${layout.center - 6} ${layout.base} Q${layout.center - 2} ${layout.base * 0.53} ${layout.center - 1.4} 70 Q${layout.center} 62 ${layout.center + 1.4} 70 Q${layout.center + 2} ${layout.base * 0.53} ${layout.center + 6} ${layout.base} Z`} fill={`url(#${prefix}-trunk)`} />
          <path d={`M${layout.center - 2} ${layout.base} L${layout.center - 0.5} 70 L${layout.center + 1} 70 L${layout.center + 3} ${layout.base}Z`} fill={`url(#${prefix}-bark)`} />
          <path d={`M${layout.center} 70V${layout.base}`} stroke="transparent" strokeWidth="20" />
          {(focused === tree.trunk.id || selected === tree.trunk.id) && <path d={`M${layout.center} 70V${layout.base}`} fill="none" stroke={focused === tree.trunk.id ? 'var(--focus-ring)' : 'var(--text-3)'} strokeWidth="1" />}
        </g>
        {layout.branches.map((twig, index) => {
          const branch = twig.branch;
          const color = BRANCH_COLOR[branch.engine];
          const isSelected = selected === branch.id;
          const isFocused = focused === branch.id;
          return <g key={`${tree.sessionKey}-${branch.id}`} ref={node => { if (node) nodes.current.set(branch.id, node); else nodes.current.delete(branch.id); }}
            data-tree-branch={branch.id} tabIndex={0} role="button" aria-label={describe(branch)} aria-pressed={isSelected}
            aria-describedby={active === branch.id ? `${prefix}-tooltip` : undefined}
            style={{ outline: 'none', cursor: 'pointer' }}
            onClick={() => { onSelect(branch.id); onOpen(branch.id); }} onKeyDown={event => branchKey(event, branch)}
            onPointerEnter={() => { if (!pointers.current.size) setHovered(branch.id); }} onPointerLeave={() => setHovered(null)}
            onFocus={() => { setFocused(branch.id); manual(); reveal(twig); }} onBlur={() => setFocused(null)}>
            {twig.stem && <path d={twig.stem} data-tree-stem fill="none" stroke={color} strokeOpacity="0.38" strokeWidth={Math.max(0.8, twig.thickness * 0.5)} />}
            <defs><mask id={`${prefix}-grow-${index}`} style={{ maskType: 'alpha' }} maskUnits="userSpaceOnUse" x={Math.min(twig.origin.x, twig.tip.x) - 20} y={twig.tip.y - 20} width={twig.length + 40} height={twig.rise + 45}>
              <motion.path d={twig.path} fill="none" stroke="var(--text)" strokeWidth={twig.thickness + 14} strokeLinecap="round"
                initial={animate ? { pathLength: 0 } : false} animate={{ pathLength: 1 }} transition={{ duration: animate ? 0.7 : 0, ease: leafEase }} />
            </mask></defs>
            {isFocused && <path d={twig.path} fill="none" stroke="var(--focus-ring)" strokeWidth={twig.thickness + 7} strokeOpacity="0.8" strokeDasharray="2 4" strokeLinecap="round" />}
            <g mask={`url(#${prefix}-grow-${index})`} pointerEvents="none">
              <path d={twig.path} fill="none" stroke={color} strokeWidth={twig.thickness + 4} opacity={isSelected ? 0.35 : 0.17} filter={`url(#${prefix}-glow)`} />
              <path data-tree-wood d={twig.ribbon} fill={color} opacity={isSelected || active === branch.id ? 1 : 0.76} />
              <path d={twig.path} fill="none" stroke={isSelected ? 'var(--text)' : color} strokeOpacity={isSelected ? 0.7 : 0.45} strokeWidth="0.65" />
            </g>
            <Tip branch={branch} point={twig.tip} animate={animate} />
            <path d={twig.path} fill="none" stroke="transparent" strokeWidth="18" strokeLinecap="round" />
          </g>;
        })}
        <g pointerEvents="none" aria-hidden="true">{leaves.filter(leaf => {
          const point = screenPoint(leaf.point, camera);
          return point.x > -12 && point.x < size.width + 12 && point.y > -12 && point.y < size.height + 12;
        }).map(leaf => {
          const width = LEAF_WIDTH[leaf.kind];
          return <motion.g key={leaf.key} transform={`translate(${leaf.point.x} ${leaf.point.y}) rotate(${leaf.angle})`}
            initial={animate ? { opacity: 0 } : false} animate={{ opacity: 0.8 }} transition={{ duration: animate ? 0.4 : 0, ease: leafEase }}>
            <path d={`M0 0Q${leaf.size * 0.35} ${-width} ${leaf.size} 0Q${leaf.size * 0.4} ${width} 0 0Z`}
              fill={leaf.color} style={{ filter: leaf.kind === 'edit' || leaf.kind === 'web' ? 'brightness(1.2)' : undefined }} />
            <path d={`M0 0L${leaf.size * 0.83} 0`} stroke="var(--bg)" strokeOpacity="0.35" strokeWidth="0.5" />
          </motion.g>;
        })}</g>
      </g>
      <g pointerEvents="none" aria-hidden="true">
        {visibleLabels.map(label => <g key={label.id} data-tree-label={label.id} transform={`translate(${label.x * camera.k + camera.x} ${label.y * camera.k + camera.y}) scale(${labelScale})`}>
          <rect width={label.width} height={label.height} rx="4" fill="var(--raised)" stroke={label.id === selected ? 'var(--text-3)' : 'var(--border)'} strokeWidth="0.7" />
          <text fill="var(--text)" fontSize={label.nameSize} fontWeight="500" fontFamily="inherit" xmlSpace="preserve">
            {label.lines.map((line, i) => <tspan data-tree-name-line key={i} x="6" y={label.lines.length === 1 ? 19 : 14 + i * 13}>{line}</tspan>)}
          </text>
          <text x="6" y="40" fill="var(--text-2)" fontSize={label.detailSize} fontFamily="inherit">{label.detail}</text>
        </g>)}
      </g>
    </svg>

    <div className="absolute right-3 top-3 flex gap-1 rounded-md border border-border p-0.5" data-tree-controls style={{ background: 'var(--raised)' }}>
      {[{ label: 'Zoom out', Icon: Minus, action: () => zoom(1 / 1.2, { x: size.width / 2, y: size.height / 2 }) },
        { label: 'Zoom in', Icon: Plus, action: () => zoom(1.2, { x: size.width / 2, y: size.height / 2 }) },
        { label: 'Fit tree', Icon: Maximize, action: () => { manual(); move(fitCamera(true)); } }].map(({ label, Icon, action }) => <button key={label} type="button" aria-label={label} title={label} onClick={action}
          className="flex h-7 w-7 items-center justify-center rounded text-text-2 outline-none hover:bg-hover hover:text-text focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"><Icon size={13} strokeWidth={1.5} aria-hidden="true" /></button>)}
    </div>

    {!tree.branches.length && <div className="pointer-events-none absolute inset-x-6 top-1/3 text-center text-[13px] leading-5 text-text-3">
      <p style={{ background: 'var(--bg)', padding: '12px 0' }}>No workers yet. Branches grow here when this chat sends one.</p>
    </div>}

    {overflow && <svg width="96" height="120" viewBox="0 0 96 120" data-tree-minimap role="group" aria-label="Tree minimap. Drag to move the view."
      className="absolute bottom-3 right-3 overflow-hidden rounded-md border border-border" style={{ background: 'var(--raised)', touchAction: 'none', cursor: 'crosshair' }}
      onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); mapMove(event); }}
      onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) mapMove(event); }}>
      <g transform={`translate(${mapX - layout.minX * mapScale} ${mapY - layout.minY * mapScale}) scale(${mapScale})`} pointerEvents="none">
        <path d={`M${layout.center} 70V${layout.base}`} stroke="var(--text-3)" strokeWidth={1 / mapScale} />
        {layout.branches.map(twig => <path key={twig.branch.id} d={`${twig.stem ?? ''} ${twig.path}`} fill="none" stroke={BRANCH_COLOR[twig.branch.engine]} opacity="0.65" strokeWidth={0.75 / mapScale} />)}
        <rect x={-camera.x / camera.k} y={-camera.y / camera.k} width={size.width / camera.k} height={size.height / camera.k}
          fill="var(--working)" fillOpacity="0.07" stroke="var(--text-2)" strokeOpacity="0.75" strokeWidth={1 / mapScale} />
      </g>
    </svg>}

    {activeBranch && <motion.div key={activeBranch.id} ref={card} id={`${prefix}-tooltip`} role="tooltip"
      initial={animate ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: animate ? 0.12 : 0 }}
      className="pointer-events-none absolute z-10 rounded-lg border border-border px-3 py-3 text-[12px] leading-[18px] text-text-2"
      style={{ width: Math.min(254, size.width - 24), maxHeight: Math.max(80, size.height - 64), overflow: 'hidden', background: 'var(--raised)',
        borderLeft: `2px solid ${BRANCH_COLOR[activeBranch.engine]}`, boxShadow: '0 8px 28px color-mix(in srgb, var(--text) 12%, transparent)',
        left: bound(activePoint.x < size.width / 2 ? activePoint.x + 16 : activePoint.x - 270, 12, Math.max(12, size.width - 266)),
        top: bound(activePoint.y + 18, 52, Math.max(52, size.height - cardHeight - 12)) }}>
      <div className="mb-1 text-[13px] font-medium text-text" style={{ overflowWrap: 'anywhere' }}>{activeBranch.name}</div>
      <div style={{ color: BRANCH_COLOR[activeBranch.engine] }}>{activeBranch.modelLabel} <span className="text-text-3">· {activeBranch.agentType}</span></div>
      <div className="mt-2 flex items-center justify-between gap-3"><span style={{ color: STATUS_COLOR[activeBranch.status] }}>{STATUS[activeBranch.status]}</span><span>{shortAge(Math.max(0, (activeBranch.end ?? cutoff) - activeBranch.start))}</span></div>
      <div>{tokensLabel(activeBranch.tokens)}</div>
      {activeBranch.leaves.length > 0 && <div className="mt-2 text-text-3">{activeBranch.leaves.map(group => `${group.count} ${LEAF_LABEL[group.kind].toLowerCase()}`).join(', ')}</div>}
      {(activeBranch.step || activeBranch.result) && <p className="mt-2 border-t border-border pt-2" style={{ overflowWrap: 'anywhere' }}>{activeBranch.status === 'running' ? activeBranch.step : activeBranch.result ? plainText(activeBranch.result).slice(0, 140) : activeBranch.step}</p>}
    </motion.div>}
  </div>;
}
