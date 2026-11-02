import type { Session, Subagent } from './shared';

export const CARD_HEIGHT = 220;
export const GAP = 12;
export type Worker = Session | Subagent;
export interface LayoutNode {
  id: string;
  x: number; y: number; w: number; h: number;
  worker: Worker;
  name: string;
  parentId?: string;
  summary?: { parentId: string; count: number; tokens: number; expanded: boolean };
}
export interface LayoutEdge { id: string; from: string; to: string; reason: string; path: string; railX?: number }

/** Smallest zoom that keeps a full-width tree inside a 400px panel. */
export const MIN_ZOOM = 0.75;

function fitZoom(layout: { bounds: { width: number; height: number } }, panelW: number, panelH: number) {
  const byWidth = panelW / layout.bounds.width;
  const byHeight = panelH / layout.bounds.height;
  return Math.min(1, Math.max(MIN_ZOOM, Math.min(byWidth, byHeight)));
}

/** Pan/zoom so the tree is readable; optional anchor focuses one card in the panel center. */
export function readableViewport(
  layout: { nodes: LayoutNode[]; bounds: { width: number; height: number } },
  panelW: number,
  panelH: number,
  anchorId?: string | null,
): { x: number; y: number; zoom: number } {
  const zoom = fitZoom(layout, panelW, panelH);
  const anchor = anchorId ? layout.nodes.find((n) => n.id === anchorId) : undefined;
  const working = layout.nodes
    .filter((n) => !n.summary && n.worker.status === 'working')
    .sort((a, b) => b.worker.started.localeCompare(a.worker.started) || b.id.localeCompare(a.id))[0];
  const focus = anchor ?? working ?? layout.nodes[0];
  if (!focus) return { x: 0, y: 0, zoom };
  let x = panelW / 2 - (focus.x + focus.w / 2) * zoom;
  let y = panelH / 2 - (focus.y + focus.h / 2) * zoom;
  const pad = 8;
  for (const n of layout.nodes) {
    const left = n.x * zoom + x;
    const right = (n.x + n.w) * zoom + x;
    const top = n.y * zoom + y;
    const bottom = (n.y + n.h) * zoom + y;
    if (left < pad) x += pad - left;
    if (right > panelW - pad) x -= right - (panelW - pad);
    if (top < pad) y += pad - top;
    if (bottom > panelH - pad) y -= bottom - (panelH - pad);
  }
  return { x, y, zoom };
}

export function layoutSession(session: Session, { width = 400, expanded = new Set<string>(), settling = new Set<string>() }: {
  width?: number; expanded?: ReadonlySet<string>; settling?: ReadonlySet<string>;
} = {}) {
  const columns = width > 560 ? 2 : 1;
  const cardWidth = (width - GAP * (columns + 1)) / columns;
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
  const nodes: LayoutNode[] = [{ id: session.key, x: (width - cardWidth) / 2, y: GAP, w: cardWidth, h: CARD_HEIGHT, worker: session, name: 'Main session' }];
  const links: Omit<LayoutEdge, 'path'>[] = [];
  function addWorker(worker: Subagent, from: string) {
    nodes.push({ id: worker.agent_id, x: 0, y: 0, w: cardWidth, h: CARD_HEIGHT, worker, parentId: worker.parent,
      name: worker.agent_type || worker.description || 'Worker' });
    links.push({ id: `${from}>${worker.agent_id}`, from, to: worker.agent_id, reason: worker.reason || '' });
    addChildren(worker.agent_id, worker.agent_id);
  }
  function addChildren(parentId: string, visibleParent: string) {
    const siblings = children.get(parentId) || [];
    const done = siblings.filter(worker => worker.status === 'done' && !settling.has(worker.agent_id));
    let summaryAdded = false;
    for (const worker of siblings) {
      if (!done.includes(worker)) { addWorker(worker, visibleParent); continue; }
      if (summaryAdded) continue;
      summaryAdded = true;
      const id = `${parentId}:done`;
      nodes.push({ id, x: 0, y: 0, w: cardWidth, h: 64, worker: session, name: 'Finished workers',
        summary: { parentId, count: done.length, tokens: done.reduce((n, w) => n + (w.tokens?.input || 0) + (w.tokens?.output || 0), 0), expanded: expanded.has(parentId) } });
      links.push({ id: `${visibleParent}>${id}`, from: visibleParent, to: id, reason: '' });
      for (const finished of done) {
        if (expanded.has(parentId)) addWorker(finished, id);
        else addChildren(finished.agent_id, id);
      }
    }
  }
  addChildren(session.key, session.key);
  const byId = new Map(nodes.map(node => [node.id, node]));
  const branches = new Map<string, LayoutNode[]>();
  for (const link of links) branches.set(link.from, [...(branches.get(link.from) || []), byId.get(link.to)!]);
  let y = GAP + CARD_HEIGHT + GAP;
  function placeChildren(parentId: string) {
    let row: LayoutNode[] = [];
    function flush() {
      if (!row.length) return;
      row.forEach((node, i) => {
        node.x = row.length === 1 ? (width - cardWidth) / 2 : GAP + i * (cardWidth + GAP);
        node.y = y;
      });
      y += Math.max(...row.map(node => node.h)) + GAP;
      row = [];
    }
    for (const child of branches.get(parentId) || []) {
      if (branches.has(child.id) || child.summary) {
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
    const mid = GAP / 2;
    // Later rows travel through the padding so a connection never cuts across a card.
    const rail = tx > width / 2 ? width - mid : mid;
    const path = ty - sy <= GAP
      ? `M ${sx} ${sy} C ${sx} ${sy + mid}, ${tx} ${ty - mid}, ${tx} ${ty}`
      : `M ${sx} ${sy} C ${sx} ${sy + mid}, ${rail} ${sy}, ${rail} ${sy + mid} L ${rail} ${ty - mid} C ${rail} ${ty}, ${tx} ${ty - mid}, ${tx} ${ty}`;
    return { ...link, path, railX: rail };
  });
  return { nodes, edges, columns, bounds: { width, height: y } };
}
