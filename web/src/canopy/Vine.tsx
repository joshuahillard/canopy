import { useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { animate, motion, useMotionValue } from 'motion/react';
import { leafEase, leafSpring, useReducedMotionLive } from '../ui/motion';
import { usePageVisible } from '../LeafDrift';

// The vine beside a tool run: a tapered stem with a seeded wobble, a leaf on a short petiole at each
// step, curling tendrils between some steps and a bud at the growing tip. SVG only; growth is a
// transform on a mask rect, leaves and tendrils animate with transform, opacity and pathLength.

export const STEM_X = 8;
export type VineLayout = { top: number; height: number; nodes: number[] };

// Shades mix toward the page or the text colour, so the vine keeps its contrast in both themes.
const DEEP = 'color-mix(in srgb, var(--done) 72%, var(--bg))';
const FRESH = 'color-mix(in srgb, var(--done) 70%, var(--stream))';
const NEW = 'color-mix(in srgb, var(--done) 60%, var(--text))';
const SHADE = 'color-mix(in srgb, var(--done) 60%, var(--bg))';

// Small deterministic hash so wobble and tendril placement stay put across renders.
export function seedOf(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0) / 4294967295;
}

type Point = { x: number; y: number };

// A branch starts on the parent stem, `branch` px to the left, and bends over into its own column.
const BEND = 18;
function stemPoints(layout: VineLayout, seed: number, branch = 0): Point[] {
  const { height, nodes } = layout;
  const phase = seed * Math.PI * 2;
  const period = 24 + seed * 14;
  const points: Point[] = [];
  for (let y = 0; y <= height; y += 3) {
    const near = Math.min(...nodes.map(node => Math.abs(node - y)), 99);
    const settle = Math.min(1, near / 9);
    const wobble = 1.5 * Math.sin(y / period + phase) + 0.7 * Math.sin(y / (period * 2.7) + phase * 1.7);
    const t = Math.min(1, y / BEND);
    const bend = branch * (1 - t * t * (3 - 2 * t));
    points.push({ x: STEM_X - bend + wobble * settle * (1 - bend / Math.max(1, branch)), y });
  }
  if (points.at(-1)!.y !== height) points.push({ x: STEM_X, y: height });
  return points;
}

// A closed outline around the centre line, 2.2 px wide near the top of the run and 1 px at the tip.
function taperedOutline(points: Point[], height: number): string {
  const left: string[] = [];
  const right: string[] = [];
  points.forEach((p, i) => {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;
    const half = (2.2 - 1.2 * Math.min(1, p.y / Math.max(1, height))) / 2;
    left.push(`${(p.x + nx * half).toFixed(2)} ${(p.y + ny * half).toFixed(2)}`);
    right.push(`${(p.x - nx * half).toFixed(2)} ${(p.y - ny * half).toFixed(2)}`);
  });
  return `M${left.join(' L')} L${right.reverse().join(' L')} Z`;
}

function centreLine(points: Point[]): string {
  return points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ');
}

// A thin spiral that curls out from the stem.
function tendrilPath(x: number, y: number, side: 1 | -1, size: number): string {
  const parts: string[] = [];
  for (let t = 0; t <= 1.001; t += 0.05) {
    const angle = t * Math.PI * 3.1;
    const radius = size * (0.15 + 0.85 * t);
    const px = x + side * (radius * Math.cos(angle) + size * 0.9 * t + size * 0.2);
    const py = y - radius * Math.sin(angle) * 0.9;
    parts.push(`${t ? 'L' : 'M'}${px.toFixed(2)} ${py.toFixed(2)}`);
  }
  return parts.join(' ');
}

export function Vine({ layout, seed, busy, branch = 0 }: { layout: VineLayout; seed: number; busy: boolean; branch?: number }) {
  const reduced = useReducedMotionLive();
  const visible = usePageVisible();
  const drawn = useMotionValue(reduced ? layout.height + 30 : 0);
  const pending = useRef(layout.height + 30);
  const growth = useRef<ReturnType<typeof animate> | null>(null);
  useLayoutEffect(() => {
    pending.current = layout.height + 30;
    if (reduced || !visible) {
      growth.current?.stop();
      growth.current = null;
      drawn.set(pending.current);
      return;
    }
    // Coalesce arriving steps into the next segment without restarting the current one.
    const grow = () => {
      const target = pending.current;
      growth.current = animate(drawn, target, {
        ...leafSpring,
        onComplete: () => {
          growth.current = null;
          if (pending.current !== target) grow();
        },
      });
    };
    if (!growth.current && drawn.get() !== pending.current) grow();
  }, [layout.height, reduced, visible, drawn]);
  useLayoutEffect(() => () => {
    growth.current?.stop();
    growth.current = null;
  }, []);
  const id = useId();
  const points = useMemo(() => stemPoints(layout, seed, branch), [layout, seed, branch]);
  const outline = useMemo(() => taperedOutline(points, layout.height), [points, layout.height]);
  const centre = useMemo(() => centreLine(points), [points]);
  const tendrils = layout.nodes.slice(0, -1).flatMap((node, i) => {
    const next = layout.nodes[i + 1];
    if (next - node < 26 || seedOf(`${seed}:${i}`) < 0.45) return [];
    const y = node + (next - node) * (0.4 + seedOf(`${seed}:${i}:y`) * 0.25);
    const side: 1 | -1 = i % 2 ? -1 : 1;
    return [{ key: i, d: tendrilPath(STEM_X, y, side, 3.6 + seedOf(`${seed}:${i}:s`) * 1.4) }];
  });
  const tip = layout.height;
  return <svg aria-hidden focusable="false" data-tool-rail width={20} height={layout.height + 12} className="pointer-events-none absolute -left-[20px] overflow-visible" style={{ top: layout.top }}>
    <defs>
      <linearGradient id={`${id}-stem`} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={0} y2={layout.height}>
        <stop offset="0" stopColor={DEEP} stopOpacity={0.7} />
        <stop offset="1" stopColor={FRESH} stopOpacity={0.56} />
      </linearGradient>
      <mask id={`${id}-grow`} maskUnits="userSpaceOnUse" x={-10 - branch} y={-10} width={40 + branch} height={layout.height + 30}>
        <motion.rect x={-10 - branch} y={-10} width={40 + branch} height={1} fill="#fff" style={{ scaleY: drawn, originX: 0, originY: 0, transformBox: 'fill-box' }} />
      </mask>
    </defs>
    <g mask={`url(#${id}-grow)`}>
      <path d={outline} fill={`url(#${id}-stem)`} />
      <path d={centre} fill="none" stroke={SHADE} strokeWidth={0.5} strokeLinecap="round" opacity={0.32} />
      {tendrils.map(tendril => <motion.path key={tendril.key} d={tendril.d} fill="none" stroke={FRESH} strokeWidth={0.75} strokeLinecap="round" opacity={0.6}
        initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={reduced ? { duration: 0 } : { duration: 0.8, ease: leafEase }} />)}
      {busy && <motion.path d={`M${STEM_X} ${tip - 4} C${STEM_X + 2.6} ${tip - 1.5} ${STEM_X + 1.6} ${tip + 3.5} ${STEM_X} ${tip + 5} C${STEM_X - 1.6} ${tip + 3.5} ${STEM_X - 2.6} ${tip - 1.5} ${STEM_X} ${tip - 4}Z`}
        fill={NEW} animate={reduced || !visible ? { opacity: 0.85 } : { opacity: [0.6, 0.95, 0.6] }} transition={reduced || !visible ? { duration: 0 } : { duration: 2.8, ease: 'easeInOut', repeat: Infinity }} />}
    </g>
  </svg>;
}

// Pointed ovate leaf, slightly fuller on its upper lobe, in a 0 to 24 box with the base at (0, 12).
const BLADE = 'M0 12C3.5 4.5 11 0.8 23.2 9.4C24.2 10.1 24.2 10.9 23.2 11.4C13 19.6 4.5 18.4 0 12Z';
const MIDRIB = 'M1 12Q12 10.2 22.4 10.3';
const VEINS = 'M6.5 10.6Q9.5 6.6 13 4.4M11.5 9.9Q15 6.4 18.5 5.6M8 12.8Q11 15.6 14.5 16.2';

export function VineLeaf({ index, running = false, failed = false }: { index: number; running?: boolean; failed?: boolean }) {
  const reduced = useReducedMotionLive();
  const visible = usePageVisible();
  const id = useId();
  const left = index % 2 === 0;
  const size = 8 + (index * 7) % 5;
  // Mirroring flips the sense of rotation, so one angle works for both sides.
  const rest = -38;
  const fold = -100;
  const base = failed ? 'var(--stale)' : running ? NEW : DEEP;
  const tipColor = failed ? 'color-mix(in srgb, var(--stale) 70%, var(--text))' : running ? 'color-mix(in srgb, var(--done) 50%, var(--text))' : FRESH;
  const sway = running && !reduced && visible;
  // The leaf box sits with its base at the stem; it is mirrored on the left side.
  return <motion.span aria-hidden data-vine-node className="pointer-events-none absolute -left-[12px] top-1/2 h-0 w-0"
    animate={{ rotate: sway ? [0, 3, 0, -3, 0] : 0 }} transition={reduced || !visible ? { duration: 0 } : sway ? { duration: 6, ease: 'easeInOut', repeat: Infinity } : leafSpring}>
    <motion.svg data-vine-leaf width={size + 3} height={size} viewBox="-3 0 27 24" focusable="false" className="absolute"
      style={{ left: left ? -(size + 3) : 0, top: -size / 2, originX: left ? 1 : 0, originY: 0.5, scaleX: left ? -1 : 1 }}
      initial={reduced || !running ? false : { scale: 0.15, rotate: fold, opacity: 0 }}
      animate={{ opacity: failed ? 0.95 : running ? 0.92 : 0.8, scale: 1, rotate: rest }}
      transition={reduced || !running ? { duration: 0 } : { ...leafSpring, delay: 0.3 + Math.min(index, 6) * 0.08, opacity: { duration: 0.45, ease: leafEase, delay: 0.3 + Math.min(index, 6) * 0.08 } }}>
      <defs>
        <linearGradient id={`${id}-blade`} gradientUnits="userSpaceOnUse" x1={0} y1={12} x2={24} y2={10}>
          <stop offset="0" stopColor={base} />
          <stop offset="1" stopColor={tipColor} />
        </linearGradient>
      </defs>
      <path d="M-3 12L0 12" stroke={base} strokeWidth={1.1} strokeLinecap="round" />
      <path d={BLADE} fill={`url(#${id}-blade)`} />
      <path d={MIDRIB} fill="none" stroke={SHADE} strokeWidth={0.7} strokeLinecap="round" opacity={0.45} />
      <path d={VEINS} fill="none" stroke={SHADE} strokeWidth={0.5} strokeLinecap="round" opacity={0.28} />
    </motion.svg>
    <span className="absolute -left-[1.5px] -top-[1.5px] h-[3px] w-[3px] rounded-full" style={{ background: base, opacity: 0.8 }} />
  </motion.span>;
}

// Measures the anchor rows inside a container so a vine can put a node beside each. A run starts just above
// its first anchor. A branch (own data-vine-child rows only) starts at the centre of the parent row above it,
// so the bend leaves the parent's leaf, and ends at the last row's leaf (or the bottom of an output block).
export function useVineLayout(container: RefObject<HTMLElement | null>, selector: string, deps: unknown[], branch = false): VineLayout | null {
  const [layout, setLayout] = useState<VineLayout | null>(null);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const own = () => branch ? [...element.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child.hasAttribute('data-vine-child')) : [...element.querySelectorAll<HTMLElement>(selector)];
    const measure = () => {
      const anchors = own();
      if (!anchors.length) return;
      const bounds = element.getBoundingClientRect();
      const scale = (bounds.height / (element.offsetHeight || 1)) || 1;
      const centre = (box: DOMRect) => (box.top - bounds.top + box.height / 2) / scale;
      const centers = anchors.map(anchor => centre((branch ? anchor.querySelector<HTMLElement>('[data-vine-node]') ?? anchor : anchor).getBoundingClientRect()));
      let top: number;
      let end: number;
      if (branch) {
        const parent = element.parentElement?.previousElementSibling;
        top = parent ? centre(parent.getBoundingClientRect()) : 0;
        const last = anchors[anchors.length - 1];
        end = last.hasAttribute('data-vine-block') ? (last.getBoundingClientRect().bottom - bounds.top) / scale - 4 : centers[centers.length - 1];
      } else {
        top = centers[0] - 10;
        end = element.offsetHeight - 6;
      }
      const height = Math.max(20, end - top);
      const next = { top, height, nodes: centers.map(center => center - top) };
      setLayout(previous => previous && previous.top === next.top && previous.height === next.height && previous.nodes.join() === next.nodes.join() ? previous : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    own().forEach(anchor => observer.observe(anchor));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return layout;
}
