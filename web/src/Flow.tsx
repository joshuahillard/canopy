import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Session } from './shared';
import { layoutSession, type LayoutNode, type Worker } from './flowLayout';
import { leafSpring, leafFade, leafEase, breathe, edgeDraw } from './ui/motion';
import { modelInfo } from './models';
import { BrandLogo, logoFor, type LogoKind } from './logos';
import { countTokens, currentStep, formatTokens, liveEvents, plainText, type LiveEvent } from './canopy/live';

export { formatTokens } from './canopy/live';
export const tokenCount = countTokens;
export function elapsed(worker: Worker, now: number) {
  const end = 'ended' in worker ? worker.ended : worker.status === 'ended' || worker.status === 'idle' ? worker.last_seen : null;
  const seconds = Math.max(0, Math.floor(((end ? Date.parse(end) : now) - Date.parse(worker.started)) / 1000)) || 0;
  return seconds < 60 ? `${seconds}s` : seconds < 3600 ? `${Math.floor(seconds / 60)}m` : `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m`;
}
function shortModel(model: string | null) {
  return model ? modelInfo(model)?.label ?? model.replace(/^claude-/, '').replace(/-\d{8}$/, '').replace(/(\d)-(\d)/, '$1.$2').replace(/-/g, ' ').replace(/\b(opus|sonnet|haiku|gpt|astra)\b/gi, s => s.toLowerCase() === 'gpt' ? 'GPT' : s[0].toUpperCase() + s.slice(1)) : 'Model unknown';
}
const WRAPPERS: Record<string, string> = { codex: 'Codex', cursor: 'Cursor', grok: 'Grok Build' };
/** CLI wrappers report the launcher model in worker.model. Their prompt names the model doing the work. */
export function runsOn(worker: Worker): { label: string; title: string; logo: LogoKind } {
  const type = 'agent_type' in worker ? worker.agent_type : null;
  const cli = type ? WRAPPERS[type] : undefined;
  if (!cli) return { label: shortModel(worker.model), title: worker.model ?? '', logo: logoFor(worker.model) };
  const id = ('prompt' in worker ? worker.prompt : null)?.match(/^Model:\s*([\w.\-\[\]]+)/m)?.[1]?.replace(/\.+$/, '');
  const model = id ? modelInfo(id)?.label ?? id : cli;
  return { label: model, title: `${cli} CLI${id ? ` on ${id}` : ''}, launched by a ${shortModel(worker.model)} wrapper`, logo: logoFor(id ?? null, type === 'grok' ? 'grok' : type === 'codex' ? 'codex' : 'cursor') };
}

const isDone = (worker: Worker) => worker.status === 'done' || worker.status === 'ended';
const edgeDomId = (id: string) => `canopy-edge-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

function WorkerNode({ node, highlighted, playing, reduced, onSelect }: { node: LayoutNode; highlighted: boolean; playing: boolean; reduced: boolean; onSelect: () => void }) {
  const { worker, name } = node;
  const model = runsOn(worker);
  const done = isDone(worker);
  const active = worker.status === 'working';
  const step = currentStep(worker);
  const reason = 'reason' in worker ? worker.reason || worker.prompt?.match(/^Reason:\s*(.+)/m)?.[1] : worker.ask;
  const statusColor = done ? 'var(--ended)' : `var(--${worker.status})`;
  return <motion.button type="button" onClick={onSelect}
    className="relative flex h-full w-full min-w-0 items-center gap-2.5 rounded-[10px] border bg-raised px-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
    style={{ borderColor: highlighted ? 'var(--accent-text)' : 'var(--border)' }}
    animate={{ opacity: done ? 0.55 : 1 }} transition={reduced ? { duration: 0 } : { duration: 0.9, ease: leafEase }}
    title={reason ? `Reason: ${plainText(reason)}` : undefined} aria-label={`${plainText(name)}, ${model.label}, ${step}`}>
    {active && <motion.span aria-hidden="true" className="pointer-events-none absolute -inset-[3px] rounded-[13px] border border-working"
      animate={!reduced && playing ? breathe.animate : { opacity: 0.6 }} transition={!reduced && playing ? breathe.transition : { duration: 0 }} />}
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-hover"><BrandLogo kind={model.logo} size={14} /></span>
    <span className="flex min-w-0 flex-1 flex-col leading-4">
      <span className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[13px] font-medium leading-[18px] text-text">{plainText(name)}</span>
        <span className="shrink-0 text-[12px] tabular-nums text-text-3">{formatTokens(tokenCount(worker))}</span>
      </span>
      <span className="truncate text-[12px] text-text-3" title={model.title}>{plainText(model.label)}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-text-2">
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: statusColor }} />
        <span className="relative min-w-0 flex-1 overflow-hidden" style={{ height: 16 }}>
          <AnimatePresence initial={false}>
            <motion.span key={step} className="absolute inset-0 truncate" title={step}
              initial={{ opacity: reduced ? 1 : 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={reduced ? { duration: 0 } : leafFade}>{step}</motion.span>
          </AnimatePresence>
        </span>
      </span>
    </span>
  </motion.button>;
}

function SummaryNode({ node, onToggle }: { node: LayoutNode; onToggle: () => void }) {
  const summary = node.summary!;
  return <button type="button" aria-expanded={summary.expanded} onClick={onToggle}
    className="flex h-full w-full items-center gap-2.5 rounded-[10px] border border-dashed border-border bg-transparent px-2.5 text-left text-text-2 hover:bg-hover focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-hover text-[12px] tabular-nums text-text-2">{summary.count}</span>
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-[13px] font-medium leading-[18px] text-text-2">{summary.count} finished</span>
      <span className="truncate text-[12px] text-text-3">{formatTokens(summary.tokens)} tokens · {summary.expanded ? 'hide' : 'show'}</span>
    </span>
    {summary.expanded ? <ChevronDown size={14} className="shrink-0 text-text-3" /> : <ChevronRight size={14} className="shrink-0 text-text-3" />}
  </button>;
}

function Caption({ session, events, reduced, onPick }: { session: Session; events: ReturnType<typeof liveEvents>; reduced: boolean; onPick: (agentId: string) => void }) {
  const [live, setLive] = useState(true);
  const [held, setHeld] = useState<string | null>(null);
  const index = live ? 0 : Math.max(0, events.findIndex(e => e.id === held));
  const event = events[index];
  const logo = event ? (session.subagents[event.agentId] ? runsOn(session.subagents[event.agentId]).logo : logoFor(session.model)) : null;
  const older = events[index + 1];
  const newer = index > 0 ? events[index - 1] : null;
  // Screen readers hear dispatches and finishes only, never every tool step.
  const announcement = events.find(e => /^(.+ sent a worker(: .+)?|.+ finished, .+ tokens|.+ started on .+)$/.test(e.text))?.text;
  function go(target: LiveEvent | null | undefined) {
    if (!target) return;
    setLive(false);
    setHeld(target.id);
  }
  return <div className="shrink-0 border-t border-border px-2 py-2" aria-label="What is happening">
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Earlier event" disabled={!older} onClick={() => go(older)}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-3 hover:bg-hover hover:text-text disabled:opacity-30 disabled:hover:bg-transparent"><ChevronLeft size={14} /></button>
      <button type="button" aria-label="Later event" disabled={!newer} onClick={() => go(newer)}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-3 hover:bg-hover hover:text-text disabled:opacity-30 disabled:hover:bg-transparent"><ChevronRight size={14} /></button>
      <button type="button" onClick={() => { setLive(true); setHeld(null); }} aria-pressed={live}
        className={`ml-auto flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px] ${live ? 'text-text' : 'text-text-3 hover:bg-hover hover:text-text'}`}>
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: live ? 'var(--done)' : 'var(--text-3)' }} />Live
      </button>
    </div>
    <div className="relative mt-1 min-h-[44px]">
      <AnimatePresence initial={false} mode="popLayout">
        {event ? <motion.button key={event.id} type="button" onClick={() => onPick(event.agentId)} title={event.text}
          className="flex w-full items-start gap-2.5 rounded-md px-1.5 py-1.5 text-left text-[13px] leading-[18px] text-text hover:bg-hover focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          initial={reduced ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }} transition={reduced ? { duration: 0 } : leafFade}>
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-hover">{logo && <BrandLogo kind={logo} size={12} />}</span>
          <span className="line-clamp-2 break-words">{event.text}</span>
        </motion.button> : <p key="empty" className="m-0 px-1.5 py-1.5 text-[13px] text-text-3">Nothing has happened yet.</p>}
      </AnimatePresence>
    </div>
    <span className="sr-only" role="status" aria-live={live ? 'polite' : 'off'}>{announcement}</span>
  </div>;
}

function Tree({ session }: { session: Session }) {
  const motionPreference = useReducedMotion();
  const [reduced, setReduced] = useState(Boolean(motionPreference));
  const [now, setNow] = useState(Date.now);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(new Set<string>());
  const [target, setTarget] = useState<{ id: string; focus: boolean } | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef(new Map<string, HTMLElement>());
  const [completed, setCompleted] = useState(() => new Map(Object.values(session.subagents).filter(w => w.status === 'done').map(w => [w.agent_id, Date.parse(w.ended || '') || Date.now() - 4000])));
  useEffect(() => {
    // This motion version reads the preference only at mount.
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    setCompleted(previous => {
      const next = new Map(previous);
      for (const worker of Object.values(session.subagents)) {
        if (worker.status !== 'done') next.delete(worker.agent_id);
        else if (!next.has(worker.agent_id)) next.set(worker.agent_id, Date.now());
      }
      return next.size === previous.size && [...next].every(([id, ts]) => previous.get(id) === ts) ? previous : next;
    });
  }, [session]);
  useLayoutEffect(() => {
    // Measure before first paint so a saved panel width never overflows for a frame.
    if (!viewport.current) return;
    setWidth(viewport.current.clientWidth || null);
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width > 0) setWidth(entry.contentRect.width); });
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  // A finished worker keeps its node for four seconds so the ring can settle before it folds away.
  const settling = new Set(Object.values(session.subagents).filter(w => w.status === 'done' && now - (completed.get(w.agent_id) ?? now) < 4000).map(w => w.agent_id));
  const layout = layoutSession(session, { width: width ?? 400, expanded, settling });
  const events = useMemo(() => liveEvents(session, worker => runsOn(worker).label), [session]);
  const reveal = useCallback((id: string, focus = false) => {
    setExpanded(previous => {
      const next = new Set(previous);
      let worker = session.subagents[id];
      const seen = new Set<string>();
      while (worker && !seen.has(worker.agent_id)) {
        seen.add(worker.agent_id);
        if (worker.status === 'done' && Date.now() - (completed.get(worker.agent_id) ?? Date.now()) >= 4000) next.add(worker.parent);
        worker = session.subagents[worker.parent];
      }
      return next;
    });
    setHighlighted(id);
    setTarget({ id, focus });
  }, [session, completed]);
  useEffect(() => {
    if (!target) return;
    const node = layout.nodes.find(n => n.id === target.id);
    if (!node || !viewport.current) return;
    viewport.current.scrollTo({ top: Math.max(0, node.y - (viewport.current.clientHeight - node.h) / 2), behavior: reduced ? 'instant' : 'smooth' });
    if (target.focus) nodeRefs.current.get(target.id)?.focus({ preventScroll: true });
    setTarget(null);
  }, [target, layout, reduced]);
  useEffect(() => {
    const highlight = (event: Event) => setHighlighted((event as CustomEvent<{ agentId: string | null }>).detail.agentId);
    window.addEventListener('canopy:highlight', highlight);
    return () => window.removeEventListener('canopy:highlight', highlight);
  }, []);
  function toggleSummary(parentId: string) {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(parentId)) next.delete(parentId); else next.add(parentId);
      return next;
    });
  }
  const workerById = new Map(layout.nodes.map(n => [n.id, n.worker]));
  const foldIds = new Set(layout.nodes.filter(n => n.summary).map(n => n.id));
  return <div className="flex h-full min-h-0 min-w-0 flex-col">
    <div ref={viewport} className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto" style={{ overflowAnchor: 'none' }} aria-label="Canopy worker tree">
      {width !== null && <div key={String(reduced)} className="relative" style={{ height: layout.bounds.height, width: '100%' }}>
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" width={width} height={layout.bounds.height}>
          <AnimatePresence>
            {layout.edges.map(edge => {
              const child = workerById.get(edge.to);
              const flowing = !!child && child.status === 'working' && !reduced && !foldIds.has(edge.to);
              const id = edgeDomId(edge.id);
              return <g key={edge.id}>
                <motion.path id={id} d={edge.path} fill="none" stroke="var(--text-3)" strokeWidth={1.2} strokeLinecap="round"
                  initial={reduced ? { pathLength: 1, opacity: 0.55 } : { pathLength: 0, opacity: 0.55 }}
                  animate={{ pathLength: 1, opacity: child && isDone(child) ? 0.3 : 0.55 }} exit={{ opacity: 0 }}
                  transition={reduced ? { duration: 0 } : { pathLength: edgeDraw, opacity: leafFade }} />
                {flowing && [0, 1].map(k => <circle key={k} r={2.2} fill="var(--working)" opacity={0.9}>
                  <animateMotion dur="3.2s" begin={`${k * 1.6}s`} repeatCount="indefinite" calcMode="linear"><mpath href={`#${id}`} /></animateMotion>
                </circle>)}
              </g>;
            })}
          </AnimatePresence>
        </svg>
        <AnimatePresence initial={false}>
          {layout.nodes.map(node => <motion.div key={node.id} layout={!reduced} data-agent-id={node.id}
            ref={element => { if (element) nodeRefs.current.set(node.id, element); else nodeRefs.current.delete(node.id); }}
            className="absolute" style={{ left: node.x, top: node.y, width: node.w, height: node.h }}
            initial={reduced ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.985, transition: leafFade }}
            transition={reduced ? { duration: 0 } : { layout: leafSpring, opacity: { ...leafFade, delay: node.id === session.key || node.summary ? 0 : 0.6 }, y: { ...leafFade, delay: node.id === session.key || node.summary ? 0 : 0.6 } }}>
            {node.summary ? <SummaryNode node={node} onToggle={() => toggleSummary(node.summary!.parentId)} />
              : <WorkerNode node={node} highlighted={highlighted === node.id} playing reduced={reduced} onSelect={() => setHighlighted(highlighted === node.id ? null : node.id)} />}
          </motion.div>)}
        </AnimatePresence>
      </div>}
    </div>
    <Caption session={session} events={events} reduced={reduced} onPick={id => reveal(id, false)} />
  </div>;
}

export function Flow({ session }: { session: Session }) {
  return <Tree key={session.key} session={session} />;
}
