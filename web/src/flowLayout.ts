import type { Session, Subagent } from './shared';

export const CARD_WIDTH = 184;
export const CARD_HEIGHT = 112;
export const MIN_ZOOM = 0.75;
export type Worker = Session | Subagent;
export interface LayoutNode {
  id: string;
  x: number; y: number; w: number; h: number;
  worker: Worker;
  name: string;
  summary?: { parentId: string; count: number; tokens: number; expanded: boolean };
}
export interface LayoutEdge { id: string; from: string; to: string; reason: string; railX?: number }

export function layoutSession(session: Session, { width = 400, expanded = new Set<string>() }: { width?: number; expanded?: ReadonlySet<string> } = {}) {
  const workers = Object.values(session.subagents).sort((a, b) => a.started.localeCompare(b.started) || a.agent_id.localeCompare(b.agent_id));
  const children = new Map<string, Subagent[]>();
  for (const worker of workers) {
    // Incomplete hook histories can contain orphaned or cyclic parent references.
    const seen = new Set([worker.agent_id]);
    let parent = worker.parent;
    while (session.subagents[parent] && !seen.has(parent)) {
      seen.add(parent);
      parent = session.subagents[parent].parent;
    }
    const from = seen.has(parent) || !session.subagents[worker.parent] ? session.key : worker.parent;
    children.set(from, [...(children.get(from) || []), worker]);
  }
  const nodes: LayoutNode[] = [{ id: session.key, x: 0, y: 0, w: CARD_WIDTH, h: CARD_HEIGHT, worker: session, name: 'You' }];
  const edges: LayoutEdge[] = [];
  function addChildren(parentId: string, visibleParent: string) {
    const siblings = children.get(parentId) || [];
    const done = siblings.filter(worker => worker.status === 'done');
    for (const worker of siblings.filter(worker => worker.status !== 'done')) addWorker(worker, visibleParent);
    if (!done.length) return;
    const id = `${parentId}:done`;
    nodes.push({ id, x: 0, y: 0, w: CARD_WIDTH, h: 72, worker: session,
      name: `${done.length} done`, summary: { parentId, count: done.length, tokens: done.reduce((n, w) => n + (w.tokens?.input || 0) + (w.tokens?.output || 0), 0), expanded: expanded.has(parentId) } });
    edges.push({ id: `${visibleParent}>${id}`, from: visibleParent, to: id, reason: '' });
    for (const worker of done) {
      if (expanded.has(parentId)) addWorker(worker, id);
      else addChildren(worker.agent_id, id);
    }
  }
  function addWorker(worker: Subagent, from: string) {
    nodes.push({ id: worker.agent_id, x: 0, y: 0, w: CARD_WIDTH, h: CARD_HEIGHT, worker, name: worker.agent_type || 'Worker' });
    edges.push({ id: `${from}>${worker.agent_id}`, from, to: worker.agent_id, reason: worker.reason || '' });
    addChildren(worker.agent_id, worker.agent_id);
  }
  addChildren(session.key, session.key);
  const byId = new Map(nodes.map(node => [node.id, node]));
  function place(id: string, availableWidth: number): { width: number; height: number; nodes: LayoutNode[] } {
    const node = byId.get(id)!;
    const branches = edges.filter(edge => edge.from === id);
    const parts = branches.map(edge => place(edge.to, availableWidth - 24));
    const rowWidth = parts.reduce((sum, part) => sum + part.width, 0) + Math.max(0, parts.length - 1) * 20;
    const stacked = (children.get(id)?.length || branches.length) > 3 || rowWidth > availableWidth;
    const subtreeWidth = Math.max(node.w, stacked ? 24 + Math.max(0, ...parts.map(part => part.width)) : rowWidth);
    node.x = stacked ? 0 : (subtreeWidth - node.w) / 2;
    let x = 0;
    let y = node.h + 64;
    parts.forEach((part, i) => {
      const dx = stacked ? 24 : x;
      for (const child of part.nodes) { child.x += dx; child.y += y; }
      // A shared rail keeps stacked edges out of the cards above their targets.
      if (stacked) branches[i].railX = 12;
      for (const edge of edges) if (edge.railX !== undefined && part.nodes.some(child => child.id === edge.from)) edge.railX += dx;
      if (stacked) y += part.height + 48;
      else x += part.width + 20;
    });
    let height = node.h;
    if (parts.length) height = stacked ? y - 48 : node.h + 64 + Math.max(...parts.map(part => part.height));
    return { width: subtreeWidth, height, nodes: [node, ...parts.flatMap(part => part.nodes)] };
  }
  const bounds = place(session.key, width / MIN_ZOOM - 24);
  for (const node of nodes) { node.x += 12; node.y += 12; }
  for (const edge of edges) if (edge.railX !== undefined) edge.railX += 12;
  return { nodes, edges, bounds: { width: bounds.width + 24, height: bounds.height + 24 } };
}

export function readableViewport(layout: ReturnType<typeof layoutSession>, width: number, height: number, anchorId?: string | null) {
  const fit = Math.min(width / (layout.bounds.width + 24), height / (layout.bounds.height + 24), 1.05);
  const zoom = Math.max(MIN_ZOOM, fit);
  const working = layout.nodes.filter(node => !node.summary && node.worker.status === 'working');
  const anchor = layout.nodes.find(node => node.id === anchorId) || working.sort((a, b) => b.worker.started.localeCompare(a.worker.started) || b.id.localeCompare(a.id))[0] || layout.nodes[0];
  return fit >= MIN_ZOOM
    ? { x: (width - layout.bounds.width * zoom) / 2, y: (height - layout.bounds.height * zoom) / 2, zoom }
    : { x: width / 2 - (anchor.x + anchor.w / 2) * zoom, y: height / 2 - (anchor.y + anchor.h / 2) * zoom, zoom };
}
