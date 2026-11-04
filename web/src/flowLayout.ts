import type { Session, Subagent } from './shared';
import { liveEvents, workerName } from './canopy/live.ts';

/** Compact node: logo, task name, agent type and model, a two-line step and a token count. */
export const NODE_WIDTH = 220;
/** Panels wider than 480 px give each node more room so step text wraps less. */
export const WIDE_NODE_WIDTH = 280;
export const WIDE_PANEL = 480;
export const NODE_HEIGHT = 100;
export function nodeWidthFor(width: number) {
  const base = Math.min(NODE_WIDTH, width - PAD * 2);
  if (width <= WIDE_PANEL) return base;
  // Keep the column count the compact width earns, then let each node take the spare room.
  const columns = Math.max(1, Math.floor((width - PAD * 2 + GAP) / (base + GAP)));
  return Math.min(WIDE_NODE_WIDTH, Math.floor((width - PAD * 2 - (columns - 1) * GAP) / columns));
}
/** Vertical distance between rows; edges curve through it. */
export const ROW_GAP = 28;
/** Horizontal distance between nodes in one row. */
export const GAP = 12;
/** Side padding; long edges run down this margin so they never cross a node. */
export const PAD = 16;
export type Worker = Session | Subagent;
export interface LayoutNode {
  id: string;
  x: number; y: number; w: number; h: number;
  worker: Worker;
  name: string;
  parentId?: string;
}
export interface LayoutEdge { id: string; from: string; to: string; reason: string; path: string; railX?: number }

/** Horizontal distance between depth columns in the landscape layout; edges curve through it. */
export const COLUMN_GAP = 56;
/** Landscape node width. */
export const LANDSCAPE_NODE_WIDTH = 240;

export function layoutSession(session: Session, { width = 400, direction = 'down', nodeW = LANDSCAPE_NODE_WIDTH, colGap = COLUMN_GAP, rowGap = GAP, margin = { x: PAD, y: GAP } }: {
  width?: number; direction?: 'down' | 'right'; nodeW?: number; colGap?: number; rowGap?: number; margin?: { x: number; y: number };
} = {}) {
  const nodeWidth = nodeWidthFor(width);
  const columns = Math.max(1, Math.floor((width - PAD * 2 + GAP) / (nodeWidth + GAP)));
  const workers = Object.values(session.subagents).sort((a, b) => a.started.localeCompare(b.started) || a.agent_id.localeCompare(b.agent_id));
  const children = new Map<string, Subagent[]>();
  for (const worker of workers) {
    // Hook histories can contain orphaned or cyclic parent references.
    const seen = new Set([worker.agent_id]);
    let parent = worker.parent;
    while (session.subagents[parent] && !seen.has(parent)) {
      seen.add(parent);
      parent = session.subagents[parent].parent;
    }
    const from = seen.has(parent) || !session.subagents[worker.parent] ? session.key : worker.parent;
    children.set(from, [...(children.get(from) || []), worker]);
  }
  const nodes: LayoutNode[] = [{ id: session.key, x: (width - nodeWidth) / 2, y: GAP, w: nodeWidth, h: NODE_HEIGHT, worker: session, name: 'Main session' }];
  const links: Omit<LayoutEdge, 'path'>[] = [];
  function addWorker(worker: Subagent, from: string) {
    nodes.push({ id: worker.agent_id, x: 0, y: 0, w: nodeWidth, h: NODE_HEIGHT, worker, parentId: worker.parent, name: workerName(worker) });
    links.push({ id: `${from}>${worker.agent_id}`, from, to: worker.agent_id, reason: worker.reason || '' });
    addChildren(worker.agent_id);
  }
  function addChildren(parentId: string) {
    for (const worker of children.get(parentId) || []) addWorker(worker, parentId);
  }
  addChildren(session.key);
  const byId = new Map(nodes.map(node => [node.id, node]));
  const branches = new Map<string, LayoutNode[]>();
  for (const link of links) branches.set(link.from, [...(branches.get(link.from) || []), byId.get(link.to)!]);
  if (direction === 'right') {
    const w = nodeW;
    let slot = margin.y, maxDepth = 0, rows = 0;
    // Leaves take consecutive rows; a parent sits at the middle of its children.
    function place(id: string, depth: number) {
      const node = byId.get(id)!;
      node.w = w;
      node.x = margin.x + depth * (w + colGap);
      maxDepth = Math.max(maxDepth, depth);
      const kids = branches.get(id) || [];
      if (!kids.length) { node.y = slot; slot += NODE_HEIGHT + rowGap; rows++; return; }
      kids.forEach(kid => place(kid.id, depth + 1));
      node.y = (kids[0].y + kids[kids.length - 1].y) / 2;
    }
    place(session.key, 0);
    const edges = links.map(link => {
      const from = byId.get(link.from)!, to = byId.get(link.to)!;
      const sx = from.x + from.w, sy = from.y + from.h / 2, tx = to.x, ty = to.y + to.h / 2;
      const mid = (tx - sx) / 2;
      return { ...link, path: `M ${sx} ${sy} C ${sx + mid} ${sy}, ${tx - mid} ${ty}, ${tx} ${ty}` } as LayoutEdge;
    });
    return { nodes, edges, columns: maxDepth + 1, rows, bounds: { width: margin.x * 2 + (maxDepth + 1) * w + maxDepth * colGap, height: slot - rowGap + margin.y } };
  }
  let y = GAP + NODE_HEIGHT + ROW_GAP;
  function placeChildren(parentId: string) {
    let row: LayoutNode[] = [];
    function flush() {
      if (!row.length) return;
      const rowWidth = row.length * nodeWidth + (row.length - 1) * GAP;
      const left = (width - rowWidth) / 2;
      row.forEach((node, i) => { node.x = left + i * (nodeWidth + GAP); node.y = y; });
      y += NODE_HEIGHT + ROW_GAP;
      row = [];
    }
    for (const child of branches.get(parentId) || []) {
      // A node with its own crew takes a row alone so the crew sits directly under it.
      if (branches.has(child.id)) {
        flush();
        row.push(child);
        flush();
        placeChildren(child.id);
      } else {
        row.push(child);
        if (row.length === columns) flush();
      }
    }
    flush();
  }
  placeChildren(session.key);
  const edges = links.map(link => {
    const from = byId.get(link.from)!;
    const to = byId.get(link.to)!;
    const sx = from.x + from.w / 2, sy = from.y + from.h;
    const tx = to.x + to.w / 2, ty = to.y;
    const mid = ROW_GAP / 2;
    const r = 8;
    const rail = tx > width / 2 ? width - PAD / 2 : PAD / 2;
    const direct = ty - sy <= ROW_GAP;
    // Longer hops run down the side margin with rounded corners so they never cross a node.
    const d = rail > sx ? 1 : -1;
    const path = direct
      ? `M ${sx} ${sy} C ${sx} ${sy + mid}, ${tx} ${ty - mid}, ${tx} ${ty}`
      : `M ${sx} ${sy} L ${sx} ${sy + mid - r} Q ${sx} ${sy + mid} ${sx + d * r} ${sy + mid} L ${rail - d * r} ${sy + mid} Q ${rail} ${sy + mid} ${rail} ${sy + mid + r}`
        + ` L ${rail} ${ty - mid - r} Q ${rail} ${ty - mid} ${rail - d * r} ${ty - mid} L ${tx + d * r} ${ty - mid} Q ${tx} ${ty - mid} ${tx} ${ty - mid + r} L ${tx} ${ty}`;
    return { ...link, path, railX: direct ? undefined : rail };
  });
  return { nodes, edges, columns, bounds: { width, height: y - ROW_GAP + GAP } };
}

/** Smallest node font is 13 px; 11.5 px rendered is the floor. */
export const READ_FLOOR = 11.5 / 13;
export const MAX_NODE_W = 360;
/** Screen px between a fitted graph and the edge of its box. */
export const FIT_EDGE = 8;
export interface Rect { x: number; y: number; w: number; h: number }
export interface View { w: number; h: number }
type Bounds = { width: number; height: number };

/**
 * Fit the landscape graph to a view. Scale is clamped to [min, max]. When the natural layout fits at
 * min or above, spare width grows node width then column gap, spare height grows row gap, and any
 * remainder is centered via offset (screen px). When it does not fit, the natural layout is kept at
 * scale min (the readable floor) so the caller pans the camera; offset is zero.
 */
export function fitLandscape(session: Session, view: View, { min = READ_FLOOR, max = 1.5 }: { min?: number; max?: number } = {}) {
  const natural = layoutSession(session, { direction: 'right' });
  const { width: bw, height: bh } = natural.bounds;
  const fits = view.w / bw >= min && view.h / bh >= min;
  // Past the read floor the camera pans the overflowing axis; the axis that fits still spreads to fill.
  const scale = fits ? Math.min(max, Math.max(min, Math.min(view.w / bw, view.h / bh))) : min;
  const cols = natural.columns, rows = natural.rows ?? 1;
  // A fitted graph keeps only a thin screen-px edge so the nodes reach the box.
  const m = FIT_EDGE / scale;
  const margin = { x: m, y: m };
  let nodeW = LANDSCAPE_NODE_WIDTH, colGap = COLUMN_GAP, rowGap = GAP;
  let spareW = view.w / scale - 2 * m - (cols * nodeW + (cols - 1) * colGap);
  if (spareW > 0) {
    nodeW = Math.min(MAX_NODE_W, nodeW + spareW / cols);
    spareW -= (nodeW - LANDSCAPE_NODE_WIDTH) * cols;
    if (cols > 1 && spareW > 0) colGap += spareW / (cols - 1);
  }
  const spareH = view.h / scale - 2 * m - (rows * NODE_HEIGHT + (rows - 1) * GAP);
  if (spareH > 0 && rows > 1) rowGap = GAP + spareH / (rows - 1);
  const layout = layoutSession(session, { direction: 'right', nodeW, colGap, rowGap, margin });
  return { layout, scale, fits, offset: {
    x: Math.max(0, (view.w - layout.bounds.width * scale) / 2),
    y: Math.max(0, (view.h - layout.bounds.height * scale) / 2),
  } };
}

/** Union rect of the nodes whose id is in ids; null when none match. */
export function followBox(nodes: LayoutNode[], ids: string[]): Rect | null {
  const hit = nodes.filter(n => ids.includes(n.id));
  if (!hit.length) return null;
  const x = Math.min(...hit.map(n => n.x)), y = Math.min(...hit.map(n => n.y));
  return { x, y, w: Math.max(...hit.map(n => n.x + n.w)) - x, h: Math.max(...hit.map(n => n.y + n.h)) - y };
}

/** Camera translation for `translate(x,y) scale(s)`: center an axis that fits, else clamp to [view - size, 0]. */
export function clampCamera(t: { x: number; y: number }, view: View, scale: number, bounds: Bounds) {
  const axis = (pos: number, v: number, b: number) => b * scale <= v ? (v - b * scale) / 2 : Math.min(0, Math.max(v - b * scale, pos));
  return { x: axis(t.x, view.w, bounds.width), y: axis(t.y, view.h, bounds.height) };
}

/** Camera that centers box (or focus on an axis where the scaled box exceeds the view), clamped. */
export function cameraFor(box: Rect | null, view: View, scale: number, bounds: Bounds, focus?: Rect | null) {
  if (!box) return clampCamera({ x: 0, y: 0 }, view, scale, bounds);
  const axis = (bStart: number, bSize: number, fStart: number | undefined, fSize: number, v: number) => {
    const useFocus = bSize * scale > v && fStart !== undefined;
    const start = useFocus ? fStart! : bStart, size = useFocus ? fSize : bSize;
    return v / 2 - (start + size / 2) * scale;
  };
  return clampCamera({
    x: axis(box.x, box.w, focus?.x, focus?.w ?? 0, view.w),
    y: axis(box.y, box.h, focus?.y, focus?.h ?? 0, view.h),
  }, view, scale, bounds);
}

/** Top offset that centers a chart of boundsH inside a viewport of viewH; zero once the chart fills it. */
export const centerOffset = (viewH: number, boundsH: number) => Math.max(0, (viewH - boundsH) / 2);

/** Scale that fits a chart in its viewport without cropping; never above 1 or below min (then the view scrolls). */
export const fitScale = (viewW: number, viewH: number, boundsW: number, boundsH: number, min = 0.4) =>
  Math.max(min, Math.min(1, viewW / boundsW, viewH / boundsH));

/** Collapse the hook's tool/dispatch pair and retain the task on each dispatch caption. */
export function flowEvents(session: Session, modelLabel: (worker: Worker) => string) {
  function withDispatchNames(worker: Worker): Worker {
    const owner = 'agent_id' in worker ? worker.agent_id : session.key;
    const children = Object.values(session.subagents).filter(child => child.parent === owner).sort((a, b) => a.started.localeCompare(b.started));
    const dispatchIds = new Set(worker.trail.filter(entry => entry.kind === 'dispatch').map(entry => entry.tool_use_id || entry.ts));
    const seen = new Set<string>();
    return { ...worker, trail: worker.trail.flatMap(entry => {
      const id = entry.tool_use_id || entry.ts;
      if (entry.kind === 'tool' && (entry.tool_name === 'Agent' || entry.tool_name === 'Task') && dispatchIds.has(id)) return [];
      if (entry.kind !== 'dispatch') return [entry];
      if (seen.has(id)) return [];
      seen.add(id);
      const index = children.findIndex(child => !!entry.text && child.prompt?.startsWith(entry.text));
      const child = index >= 0 ? children.splice(index, 1)[0] : undefined;
      return [{ ...entry, text: child ? `Reason: ${child.description || child.reason || 'Worker task'} (${child.agent_id})` : entry.text }];
    }) };
  }
  return liveEvents({ ...withDispatchNames(session) as Session,
    subagents: Object.fromEntries(Object.entries(session.subagents).map(([id, worker]) => [id, withDispatchNames(worker) as Subagent])),
  }, modelLabel);
}
