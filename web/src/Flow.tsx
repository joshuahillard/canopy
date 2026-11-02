import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ReactFlow, ReactFlowProvider, Handle, Position, Background, getBezierPath, useReactFlow, useNodesInitialized, type Node, type NodeProps, type EdgeProps, type Edge } from '@xyflow/react';
import { Maximize, Minus, Plus } from 'lucide-react';
import type { Session } from './shared';
import { layoutSession, readableViewport, MIN_ZOOM, type LayoutNode, type Worker } from './flowLayout';
import { costOf } from './prices';
import { leafIn, leafStagger, breathe, edgeDraw } from './ui/motion';
import { modelInfo } from './models';
import { BrandLogo, logoFor, type LogoKind } from './logos';

type WorkerNode = Node<{ worker: Worker; name: string; now: number; order: number }, 'worker'>;
type SummaryNode = Node<{ summary: NonNullable<LayoutNode['summary']>; toggle: () => void }, 'summary'>;
type ReasonEdge = Edge<{ reason: string; done: boolean; railX?: number }, 'reason'>;
export const formatTokens = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}m` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
export const tokenCount = (worker: Worker) => (worker.tokens?.input || 0) + (worker.tokens?.output || 0);
export function elapsed(worker: Worker, now: number) {
  const end = 'ended' in worker ? worker.ended : worker.status === 'ended' || worker.status === 'idle' ? worker.last_seen : null;
  const seconds = Math.max(0, Math.floor(((end ? Date.parse(end) : now) - Date.parse(worker.started)) / 1000)) || 0;
  return seconds < 60 ? `${seconds}s` : seconds < 3600 ? `${Math.floor(seconds / 60)}m` : `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m`;
}
function shortModel(model: string | null) {
  return model ? model.replace(/^claude-/, '').replace(/-\d{8}$/, '').replace(/(\d)-(\d)/, '$1.$2').replace(/-/g, ' ').replace(/\b(opus|sonnet|haiku|gpt|astra)\b/gi, s => s === 'gpt' ? 'GPT' : s[0].toUpperCase() + s.slice(1)) : 'Model unknown';
}
const WRAPPERS: Record<string, string> = { codex: 'Codex', cursor: 'Cursor', grok: 'Grok Build' };
/** The codex, cursor and grok subagents are Haiku wrappers that launch a CLI; show the CLI's model instead. */
export function runsOn(worker: Worker): { label: string; title: string; logo: LogoKind } {
  const type = 'agent_type' in worker ? worker.agent_type : null;
  const cli = type ? WRAPPERS[type] : undefined;
  if (!cli) return { label: shortModel(worker.model), title: worker.model ?? '', logo: logoFor(worker.model) };
  const id = ('prompt' in worker ? worker.prompt : null)?.match(/^Model:\s*([\w.\-\[\]]+)/m)?.[1]?.replace(/\.+$/, '');
  const model = id ? modelInfo(id)?.label ?? id : cli;
  return { label: model, title: `${cli} CLI${id ? ` on ${id}` : ''}, launched by a ${shortModel(worker.model)} wrapper`, logo: logoFor(id ?? null, type === 'grok' ? 'grok' : type === 'codex' ? 'codex' : 'cursor') };
}
function WorkerCard({ data }: NodeProps<WorkerNode>) {
  const reduced = useReducedMotion();
  const { worker, name, now, order } = data;
  const done = worker.status === 'done' || worker.status === 'ended';
  const working = worker.status === 'working';
  const color = `var(--${done ? 'done' : worker.status})`;
  const step = worker.current_tool?.summary || [...worker.trail].reverse().find(t => ['say', 'message', 'end'].includes(t.kind) && t.text)?.text || ('description' in worker ? worker.description : worker.ask) || (working ? 'Working' : worker.status === 'waiting' ? 'Waiting for you' : done ? 'Finished' : 'Ready');
  return <motion.div variants={reduced ? undefined : { ...leafStagger, shown: { transition: { staggerChildren: 0.06, delayChildren: Math.min(order, 8) * 0.06 } } }} initial={reduced ? false : 'hidden'} animate="shown">
    <motion.div className={`canopy-card${done ? ' canopy-complete' : ''}`} variants={reduced ? undefined : leafIn} animate={done ? { opacity: 0.62, y: 0, rotate: 0, scale: 1 } : undefined} style={reduced ? { opacity: done ? 0.62 : 1 } : undefined} transition={reduced ? { duration: 0 } : { duration: 0.9 }}>
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <div className="canopy-name" title={name}>{name}</div>
      <div className="canopy-meta"><span className="flex min-w-0 items-center gap-1.5" title={runsOn(worker).title || undefined}><BrandLogo kind={runsOn(worker).logo} size={12} /><span className="truncate">{runsOn(worker).label}</span></span><span>{formatTokens(tokenCount(worker))}</span></div>
      <div className="canopy-track" title={worker.status}>
        <motion.div style={{ height: '100%', width: working ? '68%' : '100%', background: color, boxShadow: working ? '0 0 8px var(--working-glow)' : undefined }} animate={working && !reduced ? breathe.animate : { opacity: 1 }} transition={working && !reduced ? breathe.transition : { duration: 0 }} />
      </div>
      <div className="canopy-step" title={step}>{step}</div>
      <div className="canopy-elapsed">{worker.status === 'waiting' ? 'Waiting' : done ? 'Done' : working ? 'Working' : worker.status === 'idle' ? 'Ready' : 'Stale'}<span title="Estimated API cost by model and cache duration">~${costOf(worker.model, worker.tokens, worker.tokensByModel).toFixed(2)}</span><span>{elapsed(worker, now)}</span></div>
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </motion.div>
  </motion.div>;
}
function SummaryCard({ data }: NodeProps<SummaryNode>) {
  const reduced = useReducedMotion();
  return <motion.div variants={reduced ? undefined : leafIn} initial={reduced ? false : 'hidden'} animate="shown">
    <Handle type="target" position={Position.Top} isConnectable={false} />
    <button className="canopy-card canopy-summary nodrag" aria-expanded={data.summary.expanded} onClick={data.toggle}>
      <span className="canopy-name">{data.summary.count} done, {formatTokens(data.summary.tokens).replace('.0k', 'k')} tokens</span>
      <span className="canopy-meta">{data.summary.expanded ? 'Collapse finished workers' : 'Show finished workers'}</span>
    </button>
    <Handle type="source" position={Position.Bottom} isConnectable={false} />
  </motion.div>;
}
function DispatchEdge(props: EdgeProps<ReasonEdge>) {
  const reduced = useReducedMotion();
  const [curve, curveX, curveY] = getBezierPath(props);
  const rail = props.data?.railX;
  const path = rail === undefined ? curve : `M ${props.sourceX},${props.sourceY} V ${props.sourceY + 16} H ${rail} V ${props.targetY - 28} H ${props.targetX} V ${props.targetY}`;
  const x = rail === undefined ? curveX : props.targetX;
  const y = rail === undefined ? curveY : props.targetY - 28;
  const reason = props.data?.reason || '';
  return <g opacity={props.data?.done ? 0.62 : 1}>
    <motion.path d={path} fill="none" stroke="var(--working)" strokeWidth={1.2} initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={reduced ? { duration: 0 } : edgeDraw} />
    {reason && <g transform={`translate(${x},${y})`} className="canopy-reason"><title>{reason}</title><rect x={-86} y={-10} width={172} height={20} rx={4} fill="var(--surface)" /><text textAnchor="middle" dominantBaseline="central" fill={props.data?.done ? 'var(--text)' : 'var(--text-2)'} fontSize={10}>{reason.length > 28 ? reason.slice(0, 27) + '…' : reason}</text></g>}
  </g>;
}
const nodeTypes = { worker: WorkerCard, summary: SummaryCard };
const edgeTypes = { reason: DispatchEdge };
function Tree({ session }: { session: Session }) {
  const reduced = useReducedMotion();
  const [now, setNow] = useState(Date.now);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(new Set<string>());
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 400, height: 600 });
  const container = useRef<HTMLDivElement>(null);
  const { setViewport, zoomIn, zoomOut } = useReactFlow();
  const initialized = useNodesInitialized();
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    const highlight = (event: Event) => setHighlighted((event as CustomEvent<{ agentId: string | null }>).detail.agentId);
    window.addEventListener('canopy:highlight', highlight);
    return () => window.removeEventListener('canopy:highlight', highlight);
  }, []);
  const layout = useMemo(() => layoutSession(session, { width: size.width, expanded }), [session, size.width, expanded]);
  const newestWorking = layout.nodes.filter(n => !n.summary && n.worker.status === 'working').sort((a, b) => b.worker.started.localeCompare(a.worker.started) || b.id.localeCompare(a.id))[0]?.id;
  useEffect(() => setAnchorId(null), [newestWorking]);
  const viewport = readableViewport(layout, size.width, size.height, anchorId);
  const { x, y, zoom } = viewport;
  useEffect(() => { if (initialized) void setViewport({ x, y, zoom }, { duration: reduced ? 0 : 520 }); }, [x, y, zoom, initialized, setViewport, reduced]);
  useEffect(() => {
    if (!container.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setSize({ width, height });
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const nodes: (WorkerNode | SummaryNode)[] = layout.nodes.map((n, order) => {
    const base = { id: n.id, position: { x: n.x, y: n.y }, width: n.w, height: n.h };
    const summary = n.summary;
    if (summary) return { ...base, type: 'summary', focusable: false, data: { summary, toggle: () => {
      setAnchorId(n.id);
      setExpanded(current => {
        const next = new Set(current);
        if (next.has(summary.parentId)) next.delete(summary.parentId);
        else next.add(summary.parentId);
        return next;
      });
    } } };
    return { ...base, type: 'worker', className: highlighted === n.id ? 'canopy-highlighted' : '', data: { worker: n.worker, name: n.name, now, order }, ariaLabel: `${n.name}, ${runsOn(n.worker).label}, ${formatTokens(tokenCount(n.worker))} tokens, ${n.worker.status}`, focusable: true };
  });
  const edges: ReasonEdge[] = layout.edges.map(e => ({ id: e.id, source: e.from, target: e.to, type: 'reason', data: { reason: e.reason, done: e.to.endsWith(':done') || session.subagents[e.to]?.status === 'done', railX: e.railX } }));
  return <div ref={container} style={{ height: '100%' }}>
    <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} defaultViewport={viewport} fitViewOptions={{ padding: 0.1, minZoom: MIN_ZOOM, maxZoom: 1.05 }} minZoom={MIN_ZOOM} maxZoom={2} panOnScroll zoomOnScroll={false} nodesDraggable={false} nodesConnectable={false} edgesFocusable={false} proOptions={{ hideAttribution: true }} aria-label="Canopy worker tree">
      <Background gap={20} size={0.7} color="var(--border)" />
    </ReactFlow>
    <div className="canopy-controls" aria-label="Tree view controls">
      <button aria-label="Zoom in" onClick={() => void zoomIn({ duration: reduced ? 0 : 200 })}><Plus size={16} /></button>
      <button aria-label="Zoom out" onClick={() => void zoomOut({ duration: reduced ? 0 : 200 })}><Minus size={16} /></button>
      <button aria-label="Fit tree" title="Fit at readable scale around the newest working card" onClick={() => { setAnchorId(null); void setViewport(readableViewport(layout, size.width, size.height), { duration: reduced ? 0 : 520 }); }}><Maximize size={16} /></button>
    </div>
  </div>;
}

// Structural Flow styles live here because this area does not own the shared CSS bundle.
const styles = `
.canopy-flow { position:relative; width:100%; height:100%; min-height:240px; }
.canopy-flow .react-flow__container { position:absolute; width:100%; height:100%; top:0; left:0; }
.canopy-flow .react-flow__pane { z-index:1; touch-action:none; cursor:grab; }
.canopy-flow .react-flow__pane.dragging { cursor:grabbing; }
.canopy-flow .react-flow__viewport { transform-origin:0 0; z-index:2; pointer-events:none; }
.canopy-flow .react-flow__renderer { z-index:4; }
.canopy-flow .react-flow__nodes { pointer-events:none; transform-origin:0 0; }
.canopy-flow .react-flow__node { position:absolute; user-select:none; pointer-events:all; transform-origin:0 0; }
.canopy-flow .react-flow__node:focus-visible { outline:2px solid var(--focus-ring); outline-offset:4px; border-radius:var(--radius-s); }
.canopy-highlighted .canopy-card { border-color:var(--focus-ring); outline:1px solid var(--focus-ring); }
.canopy-flow .react-flow__edges, .canopy-flow .react-flow__edges svg { position:absolute; overflow:visible; pointer-events:none; }
.canopy-flow .react-flow__handle { position:absolute; width:1px; height:1px; opacity:0; left:50%; }
.canopy-flow .react-flow__handle-top { top:0; } .canopy-flow .react-flow__handle-bottom { bottom:0; }
.canopy-flow .react-flow__background { pointer-events:none; z-index:-1; }
.canopy-flow .react-flow__edge-labels { position:absolute; width:100%; height:100%; pointer-events:none; }
.canopy-flow .react-flow__a11y-descriptions { display:none; }
.canopy-card { box-sizing:border-box; width:184px; height:112px; padding:var(--space-3); border:1px solid var(--border); border-radius:var(--radius-s); background:var(--raised); color:var(--text); font:12px/1.35 var(--font-sans); }
.canopy-name { font-weight:600; font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.canopy-meta { display:flex; gap:var(--space-1); color:var(--text-2); margin-top:2px; font-size:11px; font-variant-numeric:tabular-nums; }
.canopy-meta span:first-child { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .canopy-meta span:last-child { margin-left:auto; }
.canopy-track { height:3px; margin:8px 0; background:var(--border); border-radius:2px; }
.canopy-step { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.canopy-elapsed { display:flex; justify-content:space-between; color:var(--text-2); font-size:10px; margin-top:4px; font-variant-numeric:tabular-nums; }
.canopy-complete .canopy-meta, .canopy-complete .canopy-elapsed { color:var(--text); }
.canopy-summary { height:72px; display:flex; flex-direction:column; justify-content:center; text-align:left; cursor:pointer; }
.canopy-summary .canopy-name { font-size:12px; }
.canopy-summary:hover { background:var(--hover); }
.canopy-summary:focus-visible { outline:2px solid var(--focus-ring); outline-offset:3px; }
.canopy-reason { pointer-events:all; cursor:help; font-family:var(--font-sans); }
.canopy-controls { position:absolute; right:var(--space-3); bottom:var(--space-3); display:flex; z-index:5; border:1px solid var(--border); background:var(--raised); border-radius:var(--radius-s); }
.canopy-controls button { width:var(--icon-btn); height:var(--icon-btn); display:grid; place-items:center; color:var(--text-2); cursor:pointer; }
.canopy-controls button:hover { background:var(--hover); } .canopy-controls button:focus-visible { outline:2px solid var(--focus-ring); }
`;
export function Flow({ session }: { session: Session }) {
  return <div className="canopy-flow"><style>{styles}</style><ReactFlowProvider key={session.key}><Tree session={session} /></ReactFlowProvider></div>;
}
