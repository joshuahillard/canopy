import dagre from '@dagrejs/dagre';
import type { Session, Subagent } from './shared';

export const CARD_WIDTH = 184;
export const CARD_HEIGHT = 112;
export type Worker = Session | Subagent;
export interface LayoutNode {
  id: string;
  x: number; y: number; w: number; h: number;
  worker: Worker;
  name: string;
}
export interface LayoutEdge { id: string; from: string; to: string; reason: string }

export function layoutSession(session: Session) {
  const workers = Object.values(session.subagents).sort((a, b) => a.started.localeCompare(b.started) || a.agent_id.localeCompare(b.agent_id));
  const graph = new dagre.graphlib.Graph().setGraph({ rankdir: 'TB', nodesep: 20, ranksep: 96, marginx: 12, marginy: 12 }).setDefaultEdgeLabel(() => ({}));
  const nodes: LayoutNode[] = [{ id: session.key, x: 0, y: 0, w: CARD_WIDTH, h: CARD_HEIGHT, worker: session, name: 'You' },
    ...workers.map(worker => ({ id: worker.agent_id, x: 0, y: 0, w: CARD_WIDTH, h: CARD_HEIGHT, worker, name: worker.agent_type || 'Worker' }))];
  for (const node of nodes) graph.setNode(node.id, { width: node.w, height: node.h });
  const edges: LayoutEdge[] = workers.map(worker => {
    // Incomplete hook histories can contain orphaned or cyclic parent references.
    const seen = new Set([worker.agent_id]);
    let parent = worker.parent;
    while (session.subagents[parent] && !seen.has(parent)) {
      seen.add(parent);
      parent = session.subagents[parent].parent;
    }
    const from = seen.has(parent) || !session.subagents[worker.parent] ? session.key : worker.parent;
    graph.setEdge(from, worker.agent_id);
    return { id: `${from}>${worker.agent_id}`, from, to: worker.agent_id, reason: worker.reason || '' };
  });
  dagre.layout(graph);
  for (const node of nodes) {
    const pos = graph.node(node.id);
    node.x = pos.x - node.w / 2;
    node.y = pos.y - node.h / 2;
  }
  return { nodes, edges, bounds: { width: graph.graph().width!, height: graph.graph().height! } };
}
