import type { Branch, CanopyTree, LeafKind } from './treeModel.ts';
import { tokensLabel } from './live.ts';

// Pure layout for the illustrative tree. World coordinates: the trunk runs up x = 0, y grows downward,
// y = PAD_TOP is now (or the replay cutoff) and the trunk base is the chat start. The world is exactly
// `width` wide, so the initial view is scale 1 with the trunk centred.

export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }
export type Measure = (text: string, px: number) => number;

export interface LayoutOptions {
  width: number;
  viewHeight: number;
  measure: Measure;
}

export interface LabelLayout {
  /** The worker's whole name, wrapped. */
  name: string[];
  /** At most one line of task text, cut at a word boundary. */
  task: string[];
  meta: string[];
  /** Top-left corner and size of the label box. */
  x: number; y: number; w: number; h: number;
  anchor: 'start' | 'end';
}

export interface LeafLayout {
  kind: LeafKind;
  x: number; y: number;
  /** Degrees, along the branch tangent plus the leaf's own tilt. */
  angle: number;
  size: number;
}

export interface BranchLayout {
  id: string;
  side: 1 | -1;
  depth: number;
  origin: Point;
  tip: Point;
  points: Point[];
  centre: string;
  outline: string;
  length: number;
  thick: number;
  label: LabelLayout;
  leaves: LeafLayout[];
  /** Whole footprint: branch, ornament and label. */
  box: Rect;
}

export interface TreeLayout {
  width: number;
  height: number;
  trunk: { top: number; bottom: number; leaves: LeafLayout[] };
  branches: BranchLayout[];
  byId: Map<string, BranchLayout>;
  /** Branches in tree order (depth first, siblings by start), trunk first: the order arrow keys walk. */
  order: string[];
  /** Position among siblings, for aria-posinset and aria-setsize. */
  siblings: Map<string, { pos: number; size: number }>;
}

export const PAD_TOP = 12;
export const MIN_GAP = 26;
export const NAME_PX = 11.5;
export const META_PX = 10.5;
export const NAME_LH = 14;
export const META_LH = 13;
export const LABEL_PAD = 2;
const EDGE = 8;
const LABEL_GAP = 10;
const LEAF_CAP = 600;
const MIN_LEN = 36;
const MIN_LEN_KID = 22;
/** Two labels on opposite sides of the trunk may share a row only when this much space separates them. */
export const CROSS_GAP = 72;

/** Greedy word wrap that never drops text: a word wider than the column breaks by character. */
export function wrapText(text: string, maxW: number, px: number, measure: Measure): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word;
    if (measure(joined, px) <= maxW) { line = joined; continue; }
    if (line) lines.push(line);
    if (measure(word, px) <= maxW) { line = word; continue; }
    let piece = '';
    for (const ch of word) {
      if (piece && measure(piece + ch, px) > maxW) { lines.push(piece); piece = ch; } else piece += ch;
    }
    line = piece;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

/** One line of `text` cut after its last whole word that fits, with an ellipsis; a first word too wide for the line is cut by character. */
export function fitLine(text: string, maxW: number, px: number, measure: Measure): string {
  if (measure(text, px) <= maxW) return text;
  const words = text.split(/\s+/).filter(Boolean);
  for (let n = words.length - 1; n > 0; n--) {
    const cut = `${words.slice(0, n).join(' ').replace(/[,.;:]+$/, '')}…`;
    if (measure(cut, px) <= maxW) return cut;
  }
  let piece = '';
  for (const ch of words[0] ?? '') { if (measure(`${piece}${ch}…`, px) > maxW) break; piece += ch; }
  return `${piece}…`;
}

/** One phrasing wherever a worker's usage is missing, with the reason for a tooltip. */
export const USAGE_MISSING = 'Usage not reported';
export const USAGE_MISSING_WHY = "The engine's hooks did not send a model or token count.";

/** Model and tokens when known; the missing part says so once. */
export function metaText(b: Branch) {
  const model = b.modelLabel === 'Model unknown' ? null : b.modelLabel;
  if (b.tokens > 0) return model ? `${model} · ${tokensLabel(b.tokens)}` : tokensLabel(b.tokens);
  return model ? `${model} · ${USAGE_MISSING}` : USAGE_MISSING;
}

function labelFor(b: Branch, maxW: number, measure: Measure) {
  const name = wrapText(b.name, maxW, NAME_PX, measure);
  const task = b.task ? [fitLine(b.task, maxW, META_PX, measure)] : [];
  const meta = wrapText(metaText(b), maxW, META_PX, measure);
  const small = [...task, ...meta];
  const widest = Math.max(...name.map(l => measure(l, NAME_PX)), ...small.map(l => measure(l, META_PX)));
  return { name, task, meta, w: Math.min(maxW, Math.ceil(widest) + 3) + LABEL_PAD * 2, h: name.length * NAME_LH + small.length * META_LH + LABEL_PAD * 2 };
}

function cubic(p0: Point, p1: Point, p2: Point, p3: Point, n: number, from = 0): Point[] {
  const out: Point[] = [];
  for (let i = from; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return out;
}

const f = (n: number) => n.toFixed(1);

/** Closed outline around the centre line, `thick` wide at the origin and a hairline at the tip. */
export function taperedOutline(points: Point[], thick: number): string {
  const left: string[] = [];
  const right: string[] = [];
  const last = points.length - 1;
  points.forEach((p, i) => {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(last, i + 1)];
    const dx = next.x - prev.x, dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const t = i / Math.max(1, last);
    const half = Math.max(0.45, thick * (1 - 0.82 * Math.sqrt(t))) / 2;
    left.push(`${f(p.x + nx * half)} ${f(p.y + ny * half)}`);
    right.push(`${f(p.x - nx * half)} ${f(p.y - ny * half)}`);
  });
  return `M${left.join(' L')} L${right.reverse().join(' L')} Z`;
}

const centreLine = (points: Point[]) => points.map((p, i) => `${i ? 'L' : 'M'}${f(p.x)} ${f(p.y)}`).join(' ');

/** Point and tangent angle at an arc-length fraction along a polyline. */
export function alongPath(points: Point[], fraction: number): { x: number; y: number; angle: number; nx: number; ny: number } {
  const segs: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) { const d = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y); segs.push(d); total += d; }
  let want = Math.max(0, Math.min(1, fraction)) * total;
  for (let i = 0; i < segs.length; i++) {
    if (want <= segs[i] || i === segs.length - 1) {
      const a = points[i], b = points[i + 1];
      const t = segs[i] ? Math.min(1, want / segs[i]) : 0;
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
      return { x: a.x + dx * t, y: a.y + dy * t, angle: Math.atan2(dy, dx) * 180 / Math.PI, nx: -dy / len, ny: dx / len };
    }
    want -= segs[i];
  }
  const p = points[0];
  return { x: p.x, y: p.y, angle: 0, nx: 0, ny: -1 };
}

const intersects = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

interface Ctx {
  tree: CanopyTree;
  width: number;
  measure: Measure;
  /** Placed labels: side, distance of the trunk-facing edge from the trunk, and vertical extent. */
  labels: { side: 1 | -1; near: number; y: number; h: number }[];
  timeY: (t: number) => number;
  refDur: number;
  out: BranchLayout[];
  lastOrigin: number;
}

const nearOf = (side: 1 | -1, x: number, w: number) => side === 1 ? x : -(x + w);

/**
 * How far a label must move down so it does not share a row with a label hugging the trunk from the other side;
 * two names a few pixels apart across the trunk read as one line.
 */
function clearAcross(ctx: Ctx, side: 1 | -1, x: number, y: number, w: number, h: number): number {
  const near = nearOf(side, x, w);
  let shift = 0;
  for (let moved = true; moved;) {
    moved = false;
    for (const o of ctx.labels) {
      if (o.side === side || near + o.near >= CROSS_GAP) continue;
      if (y + shift < o.y + o.h + 4 && y + shift + h + 4 > o.y) { shift = o.y + o.h + 4 - y; moved = true; }
    }
  }
  return shift;
}

function kidsOf(ctx: Ctx, b: Branch): Branch[] {
  return b.children.map(id => ctx.tree.byId.get(id)!).filter(Boolean).sort((a, c) => c.start - a.start || a.id.localeCompare(c.id));
}

/**
 * Places one branch and its subtree on `side`, working downward from `cursor` (the lowest y already used on
 * this side). `inner` is the x where this depth's content starts (0 on the trunk, the parent's vertical
 * section for nested crew). Returns the next free y.
 */
function place(ctx: Ctx, b: Branch, side: 1 | -1, inner: number, cursor: number): number {
  const { tree, width, measure } = ctx;
  const half = width / 2;
  const outer = half - EDGE;
  const depth = Math.max(1, b.depth);
  const kids = kidsOf(ctx, b);
  const dur = Math.max(0, (b.end ?? tree.at) - b.start);
  const thick = (1.5 + 6 * Math.sqrt(Math.min(1, b.tokens / tree.maxTokens))) * (depth > 1 ? 0.8 : 1);
  const minLen = depth > 1 ? MIN_LEN_KID : MIN_LEN;
  const lenMax = Math.max(minLen, Math.min(0.46 * width, outer - inner - 10) * (depth > 1 ? 0.75 : 1));
  const length = Math.min(lenMax, minLen + (lenMax - minLen) * Math.sqrt(Math.min(1, dur / ctx.refDur)));
  const maxLabelW = Math.max(40, outer - inner - EDGE);
  const label = labelFor(b, maxLabelW, measure);
  const anchor: 'start' | 'end' = side === 1 ? 'start' : 'end';
  const labelX = (tipAbs: number) => {
    const left = Math.max(inner + 8, Math.min(tipAbs - 14, outer - label.w));
    return side === 1 ? left : -(left + label.w);
  };

  if (!kids.length) {
    const rise = Math.min(22, length * 0.28);
    const h = label.h + LABEL_GAP + rise;
    let y0 = Math.max(ctx.timeY(b.start), cursor + h, ctx.lastOrigin + 2);
    const lx = labelX(inner + length);
    const boxOf = (yo: number): Rect => ({
      x: Math.min(lx, side === 1 ? inner : -(inner + length)) - 2, y: yo - h,
      w: Math.max(lx + label.w, side === 1 ? inner + length : -inner) - Math.min(lx, side === 1 ? inner : -(inner + length)) + 4, h: h + thick / 2 + 8,
    });
    const labelY = (yo: number) => yo - rise - LABEL_GAP - label.h;
    y0 += clearAcross(ctx, side, lx, labelY(y0), label.w, label.h);
    ctx.labels.push({ side, near: nearOf(side, lx, label.w), y: labelY(y0), h: label.h });
    const origin = { x: side * inner, y: y0 };
    const tip = { x: side * (inner + length), y: y0 - rise };
    const points = cubic(origin, { x: side * (inner + length * 0.42), y: y0 + 0.5 }, { x: side * (inner + length * 0.72), y: y0 - rise * 0.75 }, tip, 14);
    ctx.lastOrigin = y0;
    ctx.out.push({
      id: b.id, side, depth, origin, tip, points, centre: centreLine(points), outline: taperedOutline(points, thick), length, thick,
      label: { ...label, x: lx, y: labelY(y0), anchor }, leaves: [], box: boxOf(y0),
    });
    return y0 + thick / 2 + 8;
  }

  // A parent bends outward then runs upward through its crew, which sprout from the vertical section.
  const attach = Math.min(inner + Math.max(28, Math.round(half * 0.25)), outer - 48);
  const parentLabel = labelFor(b, Math.max(40, outer - attach - EDGE), measure);
  const plx = side === 1 ? attach + 8 : -(attach + 8 + parentLabel.w);
  let labelTop = Math.max(cursor, ctx.timeY(b.end ?? tree.at) - parentLabel.h - LABEL_GAP);
  labelTop += clearAcross(ctx, side, plx, labelTop, parentLabel.w, parentLabel.h);
  ctx.labels.push({ side, near: nearOf(side, plx, parentLabel.w), y: labelTop, h: parentLabel.h });
  const tipY = labelTop + parentLabel.h + LABEL_GAP;
  let next = tipY + 8;
  for (const kid of kids) next = place(ctx, kid, side, attach, next);
  const bend = 14;
  let y0 = Math.max(ctx.timeY(b.start), next + bend + 6, ctx.lastOrigin + 2);
  ctx.lastOrigin = y0;
  const origin = { x: side * inner, y: y0 };
  const elbow = { x: side * attach, y: y0 - bend };
  const tip = { x: side * attach, y: tipY };
  const points = cubic(origin, { x: side * (inner + (attach - inner) * 0.6), y: y0 + 0.5 }, { x: side * attach, y: y0 - bend * 0.3 }, elbow, 6);
  const rise = elbow.y - tip.y;
  const steps = Math.max(4, Math.round(rise / 24));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    points.push({ x: side * (attach + Math.sin(t * Math.PI * 2.2) * 0.8), y: elbow.y - rise * t });
  }
  const minX = Math.min(origin.x, tip.x, plx), maxX = Math.max(origin.x, tip.x, plx + parentLabel.w);
  ctx.out.push({
    id: b.id, side, depth, origin, tip, points, centre: centreLine(points), outline: taperedOutline(points, thick), length: attach - inner + rise, thick,
    label: { ...parentLabel, x: plx, y: labelTop, anchor }, leaves: [],
    box: { x: minX - 2, y: labelTop, w: maxX - minX + 4, h: y0 + thick / 2 + 8 - labelTop },
  });
  return y0 + thick / 2 + 8;
}

function leafPlan(branch: Branch, points: Point[], budget: number): LeafLayout[] {
  const dur = Math.max(1, (branch.end ?? branch.tools.at(-1)?.ts ?? branch.start) - branch.start);
  const leaves: LeafLayout[] = [];
  let flip = 0;
  for (const g of branch.leaves) {
    const n = Math.max(1, Math.min(5, Math.round(Math.min(5, g.count) * budget)));
    const f0 = Math.max(0.1, Math.min(0.88, (g.first - branch.start) / dur));
    const f1 = Math.max(f0, Math.min(0.88, (g.last - branch.start) / dur));
    for (let i = 0; i < n; i++) {
      const at = alongPath(points, f0 + (f1 - f0) * ((i + 0.5) / n));
      const side = flip++ % 2 ? 1 : -1;
      const size = 3.6 + Math.min(1, g.count / 20) * 2.4;
      leaves.push({ kind: g.kind, x: at.x + at.nx * side * 1.2, y: at.y + at.ny * side * 1.2, angle: at.angle + side * 48, size });
    }
  }
  return leaves;
}

export function layoutTree(tree: CanopyTree, opts: LayoutOptions): TreeLayout {
  const width = Math.max(280, Math.round(opts.width));
  // A resumed chat can carry workers older than its own start; the trunk base is the oldest moment.
  const start = Math.min(tree.start, ...tree.branches.map(b => b.start));
  // An idle chat's trunk tops out at its last event, so hours of quiet do not leave an empty trunk.
  const head = tree.trunk.status === 'running' || tree.branches.some(b => b.end === null) ? tree.at : Math.min(tree.at, Math.max(tree.end, start + 1000));
  const span = Math.max(1000, head - start);
  const base = Math.max(200, opts.viewHeight - 80);
  const ctx: Ctx = {
    tree, width, measure: opts.measure, labels: [],
    timeY: t => PAD_TOP + 40 + ((head - Math.min(t, head)) / span) * base,
    refDur: Math.max(1000, ...tree.branches.map(b => (b.end ?? tree.at) - b.start)),
    out: [], lastOrigin: 0,
  };
  const top = tree.trunk.children.map(id => tree.byId.get(id)!).filter(Boolean).sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  const sideOf = new Map(top.map((b, i) => [b.id, (i % 2 ? -1 : 1) as 1 | -1]));
  const cursors: Record<1 | -1, number> = { 1: PAD_TOP + 44, [-1]: PAD_TOP + 8 };
  for (const b of [...top].reverse()) {
    const side = sideOf.get(b.id)!;
    cursors[side] = place(ctx, b, side, 0, cursors[side]);
  }
  const bottom = Math.max(cursors[1], cursors[-1], PAD_TOP + 40 + base) + 24;

  // Trunk leaves follow the same time mapping the origins ended up with.
  const anchors: Point[] = [{ x: head, y: PAD_TOP }, ...ctx.out.map(l => ({ x: tree.byId.get(l.id)!.start, y: l.origin.y })), { x: start, y: bottom - 6 }]
    .sort((a, b) => b.x - a.x);
  const yOfTime = (t: number) => {
    for (let i = 1; i < anchors.length; i++) {
      if (t >= anchors[i].x) {
        const a = anchors[i - 1], b = anchors[i];
        const u = a.x === b.x ? 0 : (a.x - t) / (a.x - b.x);
        return Math.max(a.y, a.y + (b.y - a.y) * u);
      }
    }
    return bottom - 6;
  };
  let flip = 0;
  const trunkLeaves: LeafLayout[] = tree.trunk.leaves.flatMap(g => {
    const n = Math.min(5, g.count);
    return Array.from({ length: n }, (_, i) => {
      const side = flip++ % 2 ? 1 : -1;
      const y = yOfTime(g.first + (g.last - g.first) * ((i + 0.5) / n));
      return { kind: g.kind, x: side * 3, y, angle: side === 1 ? -50 : -130, size: 3.2 };
    });
  });

  const wanted = ctx.out.reduce((n, l) => n + tree.byId.get(l.id)!.leaves.reduce((m, g) => m + Math.min(5, g.count), 0), 0);
  const budget = wanted > LEAF_CAP ? LEAF_CAP / wanted : 1;
  for (const l of ctx.out) l.leaves = leafPlan(tree.byId.get(l.id)!, l.points, budget);

  const byId = new Map(ctx.out.map(l => [l.id, l]));
  const order: string[] = [];
  const siblings = new Map([[tree.trunk.id, { pos: 1, size: 1 }]]);
  const walk = (b: Branch) => {
    order.push(b.id);
    const kids = b.children.map(id => tree.byId.get(id)!).filter(Boolean).sort((a, c) => a.start - c.start || a.id.localeCompare(c.id));
    kids.forEach((k, i) => { siblings.set(k.id, { pos: i + 1, size: kids.length }); walk(k); });
  };
  walk(tree.trunk);
  return {
    width, height: bottom, trunk: { top: PAD_TOP, bottom: bottom - 6, leaves: trunkLeaves }, branches: ctx.out, byId, order, siblings,
  };
}

/** A branch's ancestors, nearest first, ending at the trunk. */
export function ancestorsOf(tree: CanopyTree, id: string): string[] {
  const out: string[] = [];
  for (let b = tree.byId.get(id); b?.parentId; b = tree.byId.get(b.parentId)) out.push(b.parentId);
  return out;
}

/** Where focus goes when the focused branch leaves the layout: its nearest ancestor still drawn, else the trunk. */
export function focusFallback(ancestors: string[], drawn: ReadonlyMap<string, unknown>, trunkId: string): string {
  return ancestors.find(id => drawn.has(id)) ?? trunkId;
}

/** Axis-aligned overlap test for layout checks and tests. */
export const overlaps = intersects;
