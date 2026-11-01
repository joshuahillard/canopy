// Pure layout for one session's agent tree. No DOM, no React: the caller passes a text measurer.
import type { Session, Subagent } from './shared';

/** Width in px of `text` at the node font (Inter 13px) or the edge-label font (Inter 12px). */
export type Measure = (text: string, font: 'node' | 'label') => number;

export type NodeKind = 'session' | 'agent' | 'crew' | 'tool';

export interface LayoutNode {
  id: string;
  kind: NodeKind;
  x: number; y: number; w: number; h: number;
  /** Display text, already truncated with an ellipsis to fit w. */
  text: string;
  /** Untruncated text for the hover title. */
  full: string;
  /** Session status, subagent status, or the parent's status for a tool leaf. */
  status: string;
  /** Tool name for kind 'tool', else null. */
  tool: string | null;
  dim: boolean;
  /** Changes when a working node starts a new tool; null when not working. */
  pulse: string | null;
}

export interface LayoutEdge {
  id: string;
  from: string;
  to: string;
  /** SVG path data. */
  d: string;
  /** Status of the target node; the renderer colors 'working' edges. */
  status: string;
  dim: boolean;
}

export interface LayoutLabel {
  id: string;
  /** Node id this label belongs to. */
  for: string;
  x: number; y: number; w: number; h: number;
  text: string;
  full: string;
  dim: boolean;
}

export interface Layout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  labels: LayoutLabel[];
  bounds: { width: number; height: number };
}

export interface LayoutOptions {
  /** Available width; units wrap to a new row past it. Default Infinity. */
  maxWidth?: number;
  /** Compact: smaller nodes, no labels, no tool leaves. */
  compact?: boolean;
}

type Tool = { name: string; text: string; id: string | null };
type Owner = { current_tool: Session['current_tool']; trail?: Subagent['trail'] };

function toolOf(x: Owner): Tool | null {
  if (x.current_tool) return { name: x.current_tool.name, text: x.current_tool.summary, id: x.current_tool.tool_use_id };
  const t = [...(x.trail ?? [])].reverse().find((e) => e.kind === 'tool' && e.tool_name);
  return t ? { name: t.tool_name!, text: t.text, id: t.tool_use_id ?? null } : null;
}

const R = 6;

function path(pts: [number, number][]): string {
  const p = pts.filter((q, i) => i === 0 || q[0] !== pts[i - 1][0] || q[1] !== pts[i - 1][1]);
  let d = `M${p[0][0]},${p[0][1]}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    const l1 = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    const l2 = Math.abs(c[0] - b[0]) + Math.abs(c[1] - b[1]);
    const r = Math.min(R, l1 / 2, l2 / 2);
    const u = (f: number[], t: number[], k: number) => `${t[0] + Math.sign(f[0] - t[0]) * k},${t[1] + Math.sign(f[1] - t[1]) * k}`;
    d += ` L${u(a, b, r)} Q${b[0]},${b[1]} ${u(c, b, r)}`;
  }
  const e = p[p.length - 1];
  return `${d} L${e[0]},${e[1]}`;
}

export function layoutSession(session: Session, measure: Measure, opts: LayoutOptions = {}): Layout {
  const maxWidth = opts.maxWidth ?? Infinity;
  const compact = !!opts.compact;
  const NH = compact ? 26 : 36, TH = 28, LB = compact ? 0 : 20, GX = 16, GY = 28, LW = 300;
  const [minW, maxW] = compact ? [96, 200] : [120, 260];
  const nodes: LayoutNode[] = [];
  const edges: LayoutEdge[] = [];
  const labels: LayoutLabel[] = [];

  const fit = (text: string, font: 'node' | 'label', limit: number) => {
    if (measure(text, font) <= limit) return text;
    let lo = 0, hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (measure(text.slice(0, mid) + '…', font) <= limit) lo = mid; else hi = mid - 1;
    }
    return text.slice(0, lo) + '…';
  };
  const widthOf = (text: string) => Math.min(maxW, Math.max(minW, Math.ceil(measure(text, 'node')) + 40));
  const mk = (id: string, kind: NodeKind, x: number, y: number, h: number, full: string, status: string, dim: boolean, pulse: string | null, tool: string | null = null): LayoutNode => {
    const w = widthOf(full);
    return { id, kind, x, y, w, h, text: fit(full, 'node', w - 40), full, status, tool, dim, pulse };
  };
  const toolText = (t: Tool) => (t.text && t.text !== t.name ? `${t.name} ${t.text}` : t.name);
  const pulseOf = (status: string, t: Tool | null) => (status === 'working' ? `${status}:${t?.id ?? ''}` : null);
  const edge = (from: LayoutNode, to: LayoutNode, d: string): LayoutEdge => ({ id: `${from.id}>${to.id}`, from: from.id, to: to.id, d, status: to.status, dim: to.dim });
  const mid = (n: LayoutNode) => n.y + n.h / 2;
  const right = (n: LayoutNode) => n.x + n.w;
  const leaf = (owner: LayoutNode, t: Tool, x: number, y: number) =>
    mk(`${owner.id}:tool`, 'tool', x, y, TH, toolText(t), owner.status, owner.dim, null, t.name);

  const all = Object.values(session.subagents).sort((a, b) => Date.parse(a.started) - Date.parse(b.started));
  const rootOf = (a: Subagent): string => (session.subagents[a.parent] ? rootOf(session.subagents[a.parent]) : a.agent_id);
  const top = all.filter((a) => !session.subagents[a.parent]);

  const firstRowY = 14;
  const S = mk(session.key, 'session', 0, firstRowY + LB, NH, session.project ?? 'session', session.status, session.status === 'ended', pulseOf(session.status, toolOf(session)));
  nodes.push(S);
  const TX = S.w + 20, X0 = S.w + 40;

  if (top.length === 0 && !compact) {
    const t = toolOf(session);
    if (t) {
      const l = leaf(S, t, X0, S.y + (NH - TH) / 2);
      nodes.push(l);
      edges.push(edge(S, l, `M${right(S)},${mid(S)} H${X0}`));
    }
  }

  const unit = (a: Subagent, ux: number, rowY: number) => {
    const un: LayoutNode[] = [], ue: LayoutEdge[] = [], ul: LayoutLabel[] = [];
    const dim = a.status === 'done';
    const A = mk(a.agent_id, 'agent', ux, rowY + LB, NH, a.agent_type ?? 'subagent', a.status, dim, pulseOf(a.status, toolOf(a)));
    un.push(A);
    const laneY = rowY - 10;
    ue.push(edge(S, A, path([[right(S), mid(S)], [TX, mid(S)], [TX, laneY], [ux - 8, laneY], [ux - 8, mid(A)], [ux, mid(A)]])));
    const child = (n: LayoutNode) => {
      un.push(n);
      ue.push(edge(A, n, path([[ux + 12, A.y + A.h], [ux + 12, mid(n)], [n.x, mid(n)]])));
    };
    const crew = all.filter((c) => c.agent_id !== a.agent_id && rootOf(c) === a.agent_id);
    let y = A.y + A.h + 8;
    if (crew.length) {
      for (const c of crew) {
        const cn = mk(c.agent_id, 'crew', ux + 24, y, NH, c.agent_type ?? 'subagent', c.status, c.status === 'done', pulseOf(c.status, toolOf(c)));
        child(cn);
        const t = compact ? null : toolOf(c);
        if (t) {
          const l = leaf(cn, t, right(cn) + 16, cn.y + (NH - TH) / 2);
          un.push(l);
          ue.push(edge(cn, l, `M${right(cn)},${mid(cn)} H${l.x}`));
        }
        y += NH + 8;
      }
    } else {
      const t = compact ? null : toolOf(a);
      if (t) child(leaf(A, t, ux + 24, y));
    }
    const full = compact ? '' : a.reason || a.description || '';
    const capped = full.length > 48 ? full.slice(0, 47) + '…' : full;
    const lw = full ? Math.min(LW, Math.ceil(measure(capped, 'label'))) : 0;
    const w = Math.max(lw, ...un.map(right).map((r) => r - ux));
    const h = Math.max(...un.map((n) => n.y + n.h)) - rowY;
    if (full) ul.push({ id: `${a.agent_id}:label`, for: a.agent_id, x: ux, y: rowY + 2, w, h: 16, text: fit(capped, 'label', w), full, dim });
    return { un, ue, ul, w, h };
  };

  let ux = X0, rowY = firstRowY, rowH = 0, rowCount = 0;
  for (const a of top) {
    let u = unit(a, ux, rowY);
    if (ux + u.w > maxWidth && rowCount > 0) {
      ux = X0; rowY += rowH + GY; rowH = 0; rowCount = 0;
      u = unit(a, ux, rowY);
    }
    nodes.push(...u.un); edges.push(...u.ue); labels.push(...u.ul);
    rowH = Math.max(rowH, u.h);
    ux += u.w + GX;
    rowCount++;
  }

  const boxes = [...nodes, ...labels];
  return {
    nodes, edges, labels,
    bounds: { width: Math.max(...boxes.map((b) => b.x + b.w)), height: Math.max(...boxes.map((b) => b.y + b.h)) },
  };
}
