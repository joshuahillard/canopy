import type { Branch, CanopyTree } from './treeModel';

export type Point = { x: number; y: number };
export type Twig = {
  branch: Branch;
  side: number;
  origin: Point;
  tip: Point;
  length: number;
  rise: number;
  thickness: number;
  path: string;
  ribbon: string;
  stem: string | null;
  label: { x: number; y: number; width: number; height: number };
};

export const bound = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function twigPoint(twig: Pick<Twig, 'origin' | 'side' | 'length' | 'rise'>, t: number): Point {
  const { origin, side, length, rise } = twig;
  const u = 1 - t;
  return {
    x: origin.x + side * length * (3 * u * u * t * 0.3 + 3 * u * t * t * 0.78 + t ** 3),
    y: origin.y + 3 * u * u * t * 2 - rise * (3 * u * t * t * 0.64 + t ** 3),
  };
}

export function layoutAstra(tree: CanopyTree, width: number, cutoff: number) {
  const center = width / 2;
  const roots = tree.branches.filter(b => b.parentId === tree.trunk.id);
  const span = Math.max(1, cutoff - tree.start);
  const labelHeight = 48;
  const gap = labelHeight + 12 + width * 0.46 * 0.23 + 36;
  const naturalHeight = Math.max(480, tree.branches.length * gap / 2);
  const heights = new Map<string, { height: number; side: number }>();
  const previous = [-gap, -gap];
  let previousHeight = 20;
  const place = (branch: Branch, lane: number, height: number) => {
    heights.set(branch.id, { height, side: lane ? 1 : -1 });
    previous[lane] = height;
    for (const id of branch.children) place(tree.byId.get(id)!, lane, previous[lane] + gap);
  };
  roots.forEach((branch, i) => {
    const lane = i % 2;
    const height = Math.max(42 + bound((branch.start - tree.start) / span, 0, 1) * naturalHeight, previous[lane] + gap, previousHeight + gap / 2);
    place(branch, lane, height);
    previousHeight = height;
  });
  const trunkHeight = Math.max(naturalHeight + gap, ...previous.map(height => height + gap));
  const base = trunkHeight + 70;
  const twigs = new Map<string, Twig>();
  const make = (branch: Branch): Twig => {
    const existing = twigs.get(branch.id);
    if (existing) return existing;
    const root = heights.get(branch.id);
    const parent = branch.parentId ? tree.byId.get(branch.parentId) : undefined;
    const parentTwig = parent && parent !== tree.trunk ? make(parent) : undefined;
    const side = root?.side ?? parentTwig?.side ?? 1;
    const fraction = parent ? bound((branch.start - parent.start) / Math.max(1, (parent.end ?? cutoff) - parent.start), 0, 1) : 0;
    const attachment = parentTwig ? twigPoint(parentTwig, fraction) : null;
    const origin = { x: center + (parentTwig ? side * Math.min(24, 10 + branch.depth * 3) : 0), y: base - (root?.height ?? 42) };
    const depthScale = 0.65 ** Math.max(0, branch.depth - 1);
    const duration = Math.max(0, (branch.end ?? cutoff) - branch.start);
    const length = Math.min(bound(3.2 * Math.sqrt(duration / 1000), 36, width * 0.46) * depthScale, width / 2 - Math.abs(origin.x - center) - 18);
    const rise = 12 + length * 0.23;
    const thickness = (1.5 + 6 * Math.sqrt(branch.tokens / Math.max(1, tree.maxTokens))) * depthScale;
    const tip = { x: origin.x + side * length, y: origin.y - rise };
    const cx1 = origin.x + side * length * 0.3;
    const cx2 = origin.x + side * length * 0.78;
    const path = `M${origin.x},${origin.y} C${cx1},${origin.y + 2} ${cx2},${origin.y - rise * 0.64} ${tip.x},${tip.y}`;
    const half = thickness / 2;
    const ribbon = `M${origin.x},${origin.y - half} C${cx1},${origin.y + 2 - half * 0.82} ${cx2},${origin.y - rise * 0.64 - half * 0.35} ${tip.x},${tip.y - 0.35} Q${tip.x + side * 0.8},${tip.y} ${tip.x},${tip.y + 0.35} C${cx2},${origin.y - rise * 0.64 + half * 0.35} ${cx1},${origin.y + 2 + half * 0.82} ${origin.x},${origin.y + half} Z`;
    const stem = attachment ? `M${attachment.x},${attachment.y} Q${origin.x},${attachment.y + 8} ${origin.x},${attachment.y - 16} L${origin.x},${origin.y}` : null;
    const label = { x: side < 0 ? 12 : center + 32, y: tip.y - labelHeight - 14, width: center - 44, height: labelHeight };
    const twig = { branch, side, origin, tip, length, rise, thickness, path, ribbon, stem, label };
    twigs.set(branch.id, twig);
    return twig;
  };
  tree.branches.forEach(make);
  const branches = tree.branches.map(b => twigs.get(b.id)!);
  const minX = 8;
  const maxX = width - 8;
  const minY = Math.min(60, ...branches.map(b => b.label.y - 4));
  // Interpolate between the spaced origins so trunk tools share the branch timeline.
  const anchors = [{ time: tree.start, y: base }, ...roots.map(b => ({ time: b.start, y: base - heights.get(b.id)!.height })), { time: cutoff, y: 70 }]
    .sort((a, b) => a.time - b.time);
  const timeY = (time: number) => {
    const i = anchors.findIndex(a => a.time >= time);
    if (i <= 0) return i === 0 ? anchors[0].y : 70;
    const before = anchors[i - 1], after = anchors[i];
    const t = bound((time - before.time) / Math.max(1, after.time - before.time), 0, 1);
    return before.y + (after.y - before.y) * t;
  };
  return { branches, center, base, minX, maxX, minY, maxY: base + 16, timeY };
}
