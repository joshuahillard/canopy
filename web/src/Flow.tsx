import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronDown, ChevronRight, Pause, Play } from 'lucide-react';
import type { Session } from './shared';
import { layoutSession, type LayoutNode, type Worker } from './flowLayout';
import { leafIn, leafSpring, leafFade, leafEase, breathe, edgeDraw } from './ui/motion';
import { modelInfo } from './models';
import { BrandLogo, logoFor, type LogoKind } from './logos';
import { countTokens, currentStep, formatTokens, liveEvents, plainText } from './canopy/live';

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

function WorkerCard({ node, now, parent, active, playing, reduced }: { node: LayoutNode; now: number; parent?: string; active: boolean; playing: boolean; reduced: boolean }) {
  const { worker, name } = node;
  const model = runsOn(worker);
  const done = worker.status === 'done' || worker.status === 'ended';
  const status = done ? 'Finished' : worker.status === 'working' ? 'Working' : worker.status === 'waiting' ? 'Waiting for you' : worker.status === 'stale' ? 'No recent update' : 'Ready';
  const step = currentStep(worker);
  const reason = plainText(('reason' in worker ? worker.reason || worker.prompt?.match(/^Reason:\s*(.+)/m)?.[1] : worker.ask) || ('reason' in worker ? 'No reason supplied' : 'Your current request'));
  return <motion.div className="relative flex h-full min-w-0 flex-col gap-2 rounded-xl border bg-raised p-3 text-[13px] font-normal leading-[18px] text-text"
    style={{ borderColor: active ? 'var(--focus-ring)' : 'var(--border)' }}
    initial={reduced ? false : 'hidden'} variants={leafIn} animate={done && !reduced && playing ? { opacity: 1, y: [0, 2, 0], rotate: 0, scale: 1, transition: { duration: 0.9, ease: leafEase } } : 'shown'}
    transition={reduced ? { duration: 0 } : undefined}>
    {active && <motion.div aria-hidden="true" className="pointer-events-none absolute -inset-1 rounded-xl border border-working"
      animate={!reduced && playing ? breathe.animate : { opacity: 0.65 }} transition={!reduced && playing ? breathe.transition : { duration: 0 }} />}
    <div className="flex min-w-0 items-center justify-between gap-2">
      <span className="truncate" title={plainText(name)}>{plainText(name)}</span>
    </div>
    <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-text-2" title={model.title}>
      <BrandLogo kind={model.logo} size={14} /><span className="truncate">{plainText(model.label)}</span>
    </div>
    <p className="m-0 truncate text-[12px] text-text-2" title={parent ? `From ${parent}` : undefined}>{parent ? `From ${plainText(parent)}` : 'host' in worker ? worker.host : 'Main session'}</p>
    <p className="m-0 min-h-9 line-clamp-2 break-words" title={`Reason: ${reason}`}><span className="text-text-2">Reason: </span>{reason}</p>
    <div className="relative min-h-9 flex-1" aria-label="Current step">
      <AnimatePresence initial={false}>
        <motion.p key={step} className="absolute inset-0 m-0 line-clamp-2 break-words" title={step}
          initial={{ opacity: reduced ? 1 : 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={reduced ? { duration: 0 } : leafFade}>{step}</motion.p>
      </AnimatePresence>
    </div>
    <div className="flex items-center justify-between gap-2 text-[12px] text-text-2 tabular-nums">
      <span className="flex min-w-0 items-center gap-1.5"><span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: `var(--${done ? 'done' : worker.status})` }} /><span className="truncate">{status}</span></span>
      <span className="shrink-0">{formatTokens(tokenCount(worker))} tokens</span><span className="shrink-0">{elapsed(worker, now)}</span>
    </div>
  </motion.div>;
}

function Tree({ session }: { session: Session }) {
  const motionPreference = useReducedMotion();
  const [reduced, setReduced] = useState(Boolean(motionPreference));
  const [now, setNow] = useState(Date.now);
  const [paused, setPaused] = useState<{ session: Session; now: number } | null>(null);
  const [follow, setFollow] = useState(false);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(new Set<string>());
  const [target, setTarget] = useState<{ id: string; focus: boolean } | null>(null);
  const [width, setWidth] = useState(400);
  const viewport = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<string, HTMLElement>());
  const followedEvent = useRef<string | null>(null);
  const view = paused?.session ?? session;
  const viewNow = paused?.now ?? now;
  const [completed, setCompleted] = useState(() => new Map(Object.values(session.subagents).filter(w => w.status === 'done').map(w => [w.agent_id, Date.parse(w.ended || '') || Date.now() - 4000])));
  useEffect(() => {
    // This motion version reads the preference only at mount.
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    const timer = setInterval(() => { if (!paused) setNow(Date.now()); }, 250);
    return () => clearInterval(timer);
  }, [paused]);
  useEffect(() => {
    setCompleted(previous => {
      const next = new Map(previous);
      for (const worker of Object.values(view.subagents)) {
        if (worker.status !== 'done') next.delete(worker.agent_id);
        else if (!next.has(worker.agent_id)) next.set(worker.agent_id, Date.now());
      }
      return next.size === previous.size && [...next].every(([id, ts]) => previous.get(id) === ts) ? previous : next;
    });
  }, [view]);
  useEffect(() => {
    if (!viewport.current) return;
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width > 0) setWidth(entry.contentRect.width); });
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  const settling = new Set(Object.values(view.subagents).filter(w => w.status === 'done' && viewNow - (completed.get(w.agent_id) ?? viewNow) < 4000).map(w => w.agent_id));
  const layout = layoutSession(view, { width, expanded, settling });
  const events = useMemo(() => liveEvents(view, worker => runsOn(worker).label), [view]);
  const reveal = useCallback((id: string, focus = false) => {
    setExpanded(previous => {
      const next = new Set(previous);
      let worker = view.subagents[id];
      const seen = new Set<string>();
      while (worker && !seen.has(worker.agent_id)) {
        seen.add(worker.agent_id);
        if (worker.status === 'done' && Date.now() - (completed.get(worker.agent_id) ?? Date.now()) >= 4000) next.add(worker.parent);
        worker = view.subagents[worker.parent];
      }
      return next;
    });
    setHighlighted(id);
    setTarget({ id, focus });
  }, [view, completed]);
  const newestId = events[0]?.id;
  const newestAgent = events[0]?.agentId;
  useEffect(() => {
    if (follow && !paused && newestId && newestAgent && followedEvent.current !== newestId) {
      followedEvent.current = newestId;
      reveal(newestAgent);
    }
  }, [follow, paused, newestId, newestAgent, reveal]);
  useEffect(() => {
    if (!target) return;
    const node = layout.nodes.find(n => n.id === target.id);
    if (!node || !viewport.current) return;
    viewport.current.scrollTo({ top: Math.max(0, node.y - (viewport.current.clientHeight - node.h) / 2), behavior: reduced ? 'instant' : 'smooth' });
    if (target.focus) cards.current.get(target.id)?.focus({ preventScroll: true });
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
  return <div className="flex h-full min-h-0 min-w-0 flex-col">
    <section aria-label="Now" className="shrink-0 border-b border-border px-3 pb-2">
      <div className="flex h-9 items-center justify-between gap-2">
        <span className="text-[13px] text-text">Now{paused ? ' · Paused' : ''}</span>
        <div className="flex items-center gap-3 text-[12px] text-text-2">
          <button type="button" className="flex min-h-8 items-center gap-1.5 rounded px-1 hover:bg-hover" aria-label={paused ? 'Play live walkthrough' : 'Pause live walkthrough'}
            onClick={() => { setNow(Date.now()); setPaused(paused ? null : { session, now }); }}>
            {paused ? <Play size={14} /> : <Pause size={14} />}{paused ? 'Play' : 'Pause'}
          </button>
          <label className="flex min-h-8 cursor-pointer items-center gap-1.5"><input type="checkbox" checked={follow} onChange={event => { followedEvent.current = null; setFollow(event.target.checked); }} className="accent-[var(--accent-fill)]" />Follow live</label>
        </div>
      </div>
      <div className="h-[108px] overflow-y-auto" aria-label="Recent agent events">
        <AnimatePresence initial={false}>
          {events.map(event => <motion.button type="button" key={event.id} layout={!reduced} variants={leafIn} initial={reduced ? false : 'hidden'} animate="shown" exit={reduced ? undefined : 'exit'} transition={reduced ? { duration: 0 } : leafSpring}
            onClick={() => reveal(event.agentId, true)} title={event.text}
            className="block min-h-9 w-full rounded px-1 py-1.5 text-left text-[13px] font-normal leading-[18px] text-text-2 hover:bg-hover hover:text-text focus-visible:text-text">
            <span className="line-clamp-2 break-words">{event.text}</span>
          </motion.button>)}
        </AnimatePresence>
      </div>
      <span className="sr-only" role="status" aria-live={paused ? 'off' : 'polite'}>{events[0]?.text}</span>
    </section>
    <div ref={viewport} className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto" style={{ overflowAnchor: 'none' }} aria-label="Canopy worker tree">
      <div key={String(reduced)} className="relative" style={{ height: layout.bounds.height, width: '100%' }}>
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" width={width} height={layout.bounds.height}>
          <AnimatePresence>
            {layout.edges.map(edge => <motion.path key={edge.id} d={edge.path} fill="none" stroke="var(--text-3)" strokeWidth={1.2}
              initial={reduced ? false : { pathLength: 0, opacity: 0.65 }} animate={{ d: edge.path, pathLength: 1, opacity: 0.65 }} exit={{ opacity: 0 }}
              transition={reduced ? { duration: 0 } : { d: leafSpring, pathLength: edgeDraw, opacity: leafFade }} />)}
          </AnimatePresence>
        </svg>
        <AnimatePresence initial={false}>
          {layout.nodes.map(node => <motion.article key={node.id} layout={!reduced} data-agent-id={node.id}
            ref={element => { if (element) cards.current.set(node.id, element); else cards.current.delete(node.id); }}
            tabIndex={node.summary ? undefined : -1} aria-label={node.summary ? undefined : `${node.name}, ${runsOn(node.worker).label}`}
            className="absolute rounded-xl outline-offset-2" style={{ left: node.x, top: node.y, width: node.w, height: node.h }}
            initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.985, transition: leafFade }}
            transition={reduced ? { duration: 0 } : { layout: leafSpring, opacity: { ...leafFade, delay: node.id === view.key || node.summary ? 0 : 0.7 } }}>
            {node.summary ? <button type="button" className="flex h-full w-full items-center justify-between gap-2 rounded-xl border border-border bg-raised px-3 text-left text-[13px] font-normal text-text hover:bg-hover"
              aria-expanded={node.summary.expanded} onClick={() => toggleSummary(node.summary!.parentId)}>
              <span className="min-w-0"><span className="block truncate">{node.summary.count} finished {node.summary.count === 1 ? 'worker' : 'workers'}</span><span className="block text-[12px] text-text-2">{formatTokens(node.summary.tokens)} tokens · {node.summary.expanded ? 'Collapse' : 'Show'}</span></span>
              {node.summary.expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button> : <WorkerCard node={node} now={viewNow} parent={node.parentId ? view.subagents[node.parentId]?.agent_type || 'Main session' : undefined} active={highlighted === node.id} playing={!paused} reduced={reduced} />}
          </motion.article>)}
        </AnimatePresence>
      </div>
    </div>
  </div>;
}

export function Flow({ session }: { session: Session }) {
  return <Tree key={session.key} session={session} />;
}
