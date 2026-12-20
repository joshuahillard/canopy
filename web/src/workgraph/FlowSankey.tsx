import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { Sankey } from 'recharts';
import type { FlowRow } from './model';

/** Counted per session over the last 365 days of receipts. */
export interface Flow { asks: number; tickets: number; shipped: number; askToTicket: number; ticketToShipped: number }

export type FlowSegment = 'asks' | 'tickets' | 'shipped' | 'noTicket' | 'notShipped';
export const SEGMENT_LABEL: Record<FlowSegment, string> = { asks: 'Ask', tickets: 'Ticket', shipped: 'Shipped', noTicket: 'No ticket', notShipped: 'Not shipped' };

/** Session rows in a segment. Bits: 1 ask, 2 ticket, 4 shipped. */
export function rowsFor(rows: FlowRow[], s: FlowSegment): FlowRow[] {
  const keep = (b: number) => (s === 'asks' ? !!(b & 1) : s === 'tickets' ? !!(b & 2) : s === 'shipped' ? !!(b & 4) : s === 'noTicket' ? !!(b & 1) && !(b & 2) : !!(b & 2) && !(b & 4));
  return (rows ?? []).filter((r) => keep(r[3]));
}

interface FlowNode { name: string; count: number; color: string; seg: FlowSegment }
type SegPick = { active: FlowSegment | null; onSegment: (s: FlowSegment | null) => void };
interface FlowLink { source: number; target: number; value: number }

/** Ask, Ticket, Shipped, plus the two sinks. Null when nothing was recorded. */
export function flowGraph(f: Flow): { nodes: FlowNode[]; links: FlowLink[] } | null {
  if (!f || (f.asks <= 0 && f.tickets <= 0 && f.shipped <= 0)) return null;
  const nodes: FlowNode[] = [
    { name: 'Ask', count: f.asks, color: 'var(--cc-1)', seg: 'asks' },
    { name: 'Ticket', count: f.tickets, color: 'var(--cc-4)', seg: 'tickets' },
    { name: 'Shipped', count: f.shipped, color: 'var(--cc-3)', seg: 'shipped' },
    { name: 'No ticket', count: Math.max(0, f.asks - f.askToTicket), color: 'var(--cc-other)', seg: 'noTicket' },
    { name: 'Not shipped', count: Math.max(0, f.tickets - f.ticketToShipped), color: 'var(--cc-other)', seg: 'notShipped' },
  ];
  const links = [
    { source: 0, target: 1, value: f.askToTicket },
    { source: 0, target: 3, value: nodes[3].count },
    { source: 1, target: 2, value: f.ticketToShipped },
    { source: 1, target: 4, value: nodes[4].count },
  ].filter((l) => l.value > 0);
  // Sessions that shipped with no ask or ticket still need a link into Shipped, or the chart would be empty.
  if (!links.length && f.shipped > 0) {
    nodes.push({ name: 'Untracked', count: f.shipped, color: 'var(--cc-other)', seg: 'shipped' });
    links.push({ source: nodes.length - 1, target: 2, value: f.shipped });
  }
  return links.length ? { nodes, links } : null;
}

type NodeProps = { x: number; y: number; width: number; height: number; payload: FlowNode; containerWidth?: number } & SegPick;
const dimOf = (active: FlowSegment | null, seg: FlowSegment) => (active && active !== seg ? ' is-dim' : '');
const toggle = (p: SegPick, seg: FlowSegment) => p.onSegment(p.active === seg ? null : seg);
function SankeyNode({ x, y, width, height, payload, containerWidth = 0, active, onSegment }: NodeProps) {
  const third = containerWidth / 3;
  const col = containerWidth <= 0 || x < third ? 'first' : x > 2 * third ? 'last' : 'mid';
  const label = `${payload.name} ${payload.count}`;
  return (
    <g className={`wg-sk-node${dimOf(active, payload.seg)}`} role="button" tabIndex={0} aria-pressed={active === payload.seg} aria-label={label}
      onClick={() => toggle({ active, onSegment }, payload.seg)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle({ active, onSegment }, payload.seg))}>
      <rect x={x} y={y} width={width} height={Math.max(height, 1)} style={{ fill: payload.color }} rx={1} />
      {col === 'first' && <text className="wg-svg-text" x={x - 6} y={y + height / 2} textAnchor="end" dominantBaseline="middle">{label}</text>}
      {col === 'last' && <text className="wg-svg-text" x={x + width + 6} y={y + height / 2} textAnchor="start" dominantBaseline="middle">{label}</text>}
      {col === 'mid' && <text className="wg-svg-text" x={x + width / 2} y={y - 6} textAnchor="middle">{label}</text>}
    </g>
  );
}

type LinkProps = { sourceX: number; targetX: number; sourceY: number; targetY: number; sourceControlX: number; targetControlX: number; linkWidth: number; payload: { target: FlowNode } } & SegPick;
function SankeyLink({ sourceX, targetX, sourceY, targetY, sourceControlX, targetControlX, linkWidth, payload, active, onSegment }: LinkProps) {
  return (
    <path role="button" tabIndex={-1} aria-label={payload.target.name} className={`wg-sk-link${dimOf(active, payload.target.seg)}`} onClick={() => toggle({ active, onSegment }, payload.target.seg)} d={`M${sourceX},${sourceY}C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`} fill="none" strokeWidth={linkWidth} style={{ stroke: payload.target.color }} />
  );
}

/** Chart size once the box has one; Recharts warns when it is drawn at width or height -1. */
function useBox(drawn: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setBox({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [drawn]);
  return { ref, ...box };
}

export function FlowSankey({ flow, active, onSegment }: { flow: Flow } & SegPick) {
  const g = flowGraph(flow);
  const { ref, w, h } = useBox(!!g);
  if (!g) return <p className="wg-quiet">No sessions recorded yet</p>;
  const nodeEl = (p: NodeProps) => <SankeyNode {...p} active={active} onSegment={onSegment} />;
  const linkEl = (p: LinkProps) => <SankeyLink {...p} active={active} onSegment={onSegment} />;
  return (
    <div ref={ref} className="wg-sk" role="group" aria-label={`Ask to shipped: ${flow.asks} asks, ${flow.tickets} with a ticket, ${flow.shipped} shipped`}>
      {w > 0 && h > 0 && <Sankey width={w} height={h} data={g} node={nodeEl as unknown as ComponentProps<typeof Sankey>['node']} link={linkEl as unknown as ComponentProps<typeof Sankey>['link']} nodeWidth={8} nodePadding={14} margin={{ top: 20, right: 100, bottom: 4, left: 64 }} />}
    </div>
  );
}
