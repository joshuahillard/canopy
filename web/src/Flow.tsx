import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, ChevronLeft, ChevronRight, MoreHorizontal, X } from 'lucide-react';
import type { Session } from './shared';
import { centerOffset, fitScale, flowEvents, layoutSession, type LayoutNode, type Worker } from './flowLayout';
import { leafSpring, leafFade, leafEase, edgeDraw, useReducedMotionLive } from './ui/motion';
import { modelInfo } from './models';
import { BrandLogo, logoFor, type LogoKind } from './logos';
import { sessionDuration } from './numbers';
import { usePageVisible } from './LeafDrift';
import { stopSession } from './api';
import { markdownToPlainText } from './markdown';
import { activityLabel, cleanType, clampWords, countTokens, currentStep, failed, lastActivity, liveEvents, plainText, shortAge, tokensLabel, type LiveEvent } from './canopy/live';

import { buildTree, type Branch, type BranchStatus } from './canopy/treeModel';
import { DEEP, VineLeaf } from './canopy/Vine';
import { COLOR, WORD } from './canopy/AgentList';
import { AgentSynopsis } from './canopy/AgentSynopsis';

export { formatTokens } from './canopy/live';
export const tokenCount = countTokens;
export function elapsed(worker: Worker, now: number) {
  return shortAge(sessionDuration(worker, now));
}
const isDone = (worker: Worker) => worker.status === 'done' || worker.status === 'ended' || worker.status === 'idle';
function shortModel(model: string | null, done = false) {
  if (!model) return done ? 'Model unknown' : 'Starting';
  return modelInfo(model)?.label ?? model.replace(/^claude-/, '').replace(/-\d{8}$/, '').replace(/(\d)-(\d)/, '$1.$2').replace(/-/g, ' ').replace(/\b(opus|sonnet|haiku|gpt|astra)\b/gi, s => s.toLowerCase() === 'gpt' ? 'GPT' : s[0].toUpperCase() + s.slice(1));
}
const WRAPPERS: Record<string, string> = { codex: 'Codex', cursor: 'Cursor', grok: 'Grok Build' };
/** CLI wrappers report the launcher model in worker.model. Their prompt names the model doing the work. */
export function runsOn(worker: Worker): { label: string; title: string; logo: LogoKind } {
  const type = 'agent_type' in worker ? worker.agent_type : null;
  const cli = type ? WRAPPERS[type] : undefined;
  if (!cli) return { label: shortModel(worker.model, isDone(worker)), title: worker.model ?? '', logo: logoFor(worker.model) };
  const id = ('prompt' in worker ? worker.prompt : null)?.match(/^Model:\s*([\w.\-\[\]]+)/m)?.[1]?.replace(/\.+$/, '');
  const model = id ? modelInfo(id)?.label ?? id : cli;
  return { label: model, title: `${cli} CLI${id ? ` on ${id}` : ''}, launched by a ${shortModel(worker.model, true)} wrapper`, logo: logoFor(id ?? null, type === 'grok' ? 'grok' : type === 'codex' ? 'codex' : 'cursor') };
}

const edgeDomId = (id: string) => `canopy-edge-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
/** Average glyph width of the 13 px step text; the budget keeps the word-boundary cut inside two lines. */
const STEP_CHAR_PX = 6.6;
const STEP_INSET = 64;
const stepBudget = (nodeWidth: number) => Math.max(24, Math.floor((nodeWidth - STEP_INSET) / STEP_CHAR_PX) * 2 - 2);

interface NodeAction { id: string; label: string; run: () => void | Promise<void>; confirm?: string }

function NodeActions({ name, actions }: { name: string; actions: NodeAction[] }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<NodeAction | null>(null);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    setConfirming(null);
    if (refocus) trigger.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return;
    items.current[0]?.focus();
    const down = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) close(false); };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [open, close, confirming]);
  async function run(action: NodeAction) {
    if (action.confirm && confirming !== action) { setConfirming(action); return; }
    setBusy(true);
    try { await action.run(); } finally { setBusy(false); close(action.id !== 'steps'); }
  }
  function onKey(event: ReactKeyboardEvent) {
    const focusable = items.current.filter(Boolean) as HTMLButtonElement[];
    const at = focusable.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = (at + (event.key === 'ArrowDown' ? 1 : -1) + focusable.length) % focusable.length;
      focusable[next]?.focus();
    } else if (event.key === 'Tab') close(false);
  }
  const itemClass = 'flex w-full items-center rounded-md px-2 py-1.5 text-left text-[12.5px] text-text hover:bg-hover focus-visible:bg-hover focus-visible:outline-none disabled:opacity-50';
  return <div ref={root} className="absolute right-1.5 top-1.5 z-10" onKeyDown={onKey}>
    <button ref={trigger} type="button" aria-label={`Actions for ${name}`} aria-haspopup="menu" aria-expanded={open}
      onClick={() => (open ? close(false) : setOpen(true))}
      className={`flex h-6 w-6 [@media(pointer:coarse)]:h-[44px] [@media(pointer:coarse)]:w-[44px] [@media(hover:none)]:opacity-100 items-center justify-center rounded-md text-text-3 transition-opacity hover:bg-hover hover:text-text focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${open ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'}`}>
      <MoreHorizontal size={14} />
    </button>
    {open && <div role="menu" aria-label={`Actions for ${name}`} className="absolute right-0 top-7 [@media(pointer:coarse)]:top-[48px] glass w-44 rounded-lg p-1">
      {confirming
        ? <div className="px-1 py-0.5">
          <p className="m-0 px-1 pb-1.5 text-[12.5px] leading-4 text-text-2">{confirming.confirm}</p>
          <div className="flex gap-1">
            <button ref={el => { items.current[0] = el; }} type="button" role="menuitem" disabled={busy} onClick={() => run(confirming)} className={`${itemClass} justify-center text-[var(--stale)]`}>{busy ? 'Stopping' : 'Stop'}</button>
            <button ref={el => { items.current[1] = el; }} type="button" role="menuitem" onClick={() => close(true)} className={`${itemClass} justify-center`}>Keep</button>
          </div>
        </div>
        : actions.map((action, i) => <button key={action.id} ref={el => { items.current[i] = el; }} type="button" role="menuitem" onClick={() => run(action)} className={itemClass}>{action.label}</button>)}
    </div>}
  </div>;
}

const statusOf = (worker: Worker, now: number): BranchStatus =>
  isDone(worker) ? ('agent_type' in worker && failed(worker) ? 'failed' : 'done') : activityLabel(worker, now).quiet ? 'quiet' : worker.status === 'waiting' ? 'waiting' : 'running';

function WorkerNode({ node, index, sessionKey, highlighted, now, liveId, onSelect }: { node: LayoutNode; index: number; sessionKey: string; highlighted: boolean; now: number; liveId: string | null; onSelect: () => void }) {
  const { worker, name } = node;
  const model = runsOn(worker);
  const done = isDone(worker);
  const isMain = !('agent_type' in worker);
  const status = statusOf(worker, now);
  const stepText = done ? `${status === 'failed' ? 'Failed after' : 'Done in'} ${elapsed(worker, now)}` : currentStep(worker);
  const step = clampWords(stepText, stepBudget(node.w));
  const type = isMain ? (worker as Session).host : cleanType((worker as Exclude<Worker, Session>).agent_type);
  const reason = 'reason' in worker ? worker.reason || worker.prompt?.match(/^Reason:\s*(.+)/m)?.[1] : worker.ask;
  const tokens = countTokens(worker);
  const meta = [plainText(model.label), elapsed(worker, now), tokens > 0 ? tokensLabel(tokens) : null].filter(Boolean).join(' · ');
  const actions: NodeAction[] = [
    { id: 'chat', label: 'Open chat', run: () => { window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: { key: sessionKey } })); } },
    ...(isMain ? [] : [{ id: 'steps', label: 'Show steps', run: () => { window.dispatchEvent(new CustomEvent('canopy:show-agent', { detail: { agentId: node.id, sessionKey } })); } }]),
    ...(isMain && liveId ? [{ id: 'stop', label: 'Stop', confirm: 'Stop this chat? The session ends now.', run: () => stopSession(liveId) }] : []),
  ];
  return <div className="group relative h-full w-full">
    <span aria-hidden="true" className="absolute left-3 top-[20px] h-0 w-0"><VineLeaf index={index} running={status === 'running'} failed={status === 'failed'} /></span>
    <button type="button" onClick={onSelect}
      className={`block h-full w-full min-w-0 overflow-hidden rounded-[6px] py-2 pl-7 pr-8 [@media(pointer:coarse)]:pr-14 text-left outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${highlighted ? 'bg-hover' : ''}`}
      title={reason ? `Reason: ${plainText(reason)}` : undefined}
      aria-label={`${plainText(name)}, ${type}, ${model.label}, ${stepText}, ${WORD[status]}`}>
      <span className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5 text-text" title={plainText(name)}>{clampWords(plainText(name), Math.floor((node.w - 110) / 7.2))}</span>
        <span className="shrink-0 text-[13px]" style={{ color: COLOR[status] }}>{WORD[status]}</span>
      </span>
      <span className="block truncate text-[13px] leading-[18px] text-text-3" title={model.title}>{meta}</span>
      <span className={`line-clamp-2 block break-words text-[13px] leading-[1.45] ${done ? 'text-text-3' : 'text-text-2'}`} title={stepText}>{step}</span>
    </button>
    <NodeActions name={plainText(name)} actions={actions} />
  </div>;
}

function SummaryNode({ node, onToggle }: { node: LayoutNode; onToggle: () => void }) {
  const summary = node.summary!;
  return <button type="button" aria-expanded={summary.expanded} onClick={onToggle}
    className="flex h-full w-full items-center gap-2.5 rounded-[6px] py-2 pl-7 pr-3 text-left text-text-2 hover:bg-hover focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-[14px] font-medium leading-5 text-text-2">{summary.count} finished</span>
      <span className="truncate text-[13px] text-text-3">{tokensLabel(summary.tokens)} · {summary.expanded ? 'hide' : 'show'}</span>
    </span>
    {summary.expanded ? <ChevronDown size={14} className="shrink-0 text-text-3" /> : <ChevronRight size={14} className="shrink-0 text-text-3" />}
  </button>;
}

/** What one opened node did: who, on what, why, where it stands and the files it changed. */
function NodeDetails({ branch, worker, now, onClose }: { branch: Branch; worker: Worker; now: number; onClose: () => void }) {
  const isMain = !('agent_type' in worker);
  const model = runsOn(worker);
  const reason = isMain ? worker.ask : worker.reason || worker.prompt?.match(/^Reason:\s*(.+)/m)?.[1];
  const tokens = countTokens(worker);
  const files = [...new Set(branch.tools.filter(t => t.kind === 'edit' && t.text).map(t => t.text))];
  const rows: [string, string | null][] = [
    ['Worker', `${plainText(branch.name)} · ${isMain ? (worker as Session).host : cleanType((worker as Exclude<Worker, Session>).agent_type)}`],
    ['Model', plainText(model.label)],
    ['Why', reason ? plainText(reason) : null],
    ['Tokens', tokens > 0 ? tokensLabel(tokens) : null],
    ['Elapsed', elapsed(worker, now)],
    ['Step', isDone(worker) ? 'Finished' : currentStep(worker)],
  ];
  return <section aria-label={`Details for ${plainText(branch.name)}`} className="max-h-[45%] shrink-0 overflow-y-auto border-t border-border px-4 py-2">
    <div className="flex items-baseline gap-2">
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5 text-text">{plainText(branch.name)}</span>
      <span className="shrink-0 text-[13px]" style={{ color: COLOR[branch.status] }}>{WORD[branch.status]}</span>
      <button type="button" aria-label="Close details" onClick={onClose} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-text-3 hover:bg-hover hover:text-text focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"><X size={14} /></button>
    </div>
    <dl className="m-0 mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-[13px] leading-[1.45]">
      {rows.filter(([, value]) => value).map(([label, value]) => <div key={label} className="contents"><dt className="text-text-3">{label}</dt><dd className="m-0 min-w-0 break-words text-text-2">{value}</dd></div>)}
      <dt className="text-text-3">Files</dt>
      <dd className="m-0 min-w-0 break-words text-text-2">{files.length ? files.map(f => <span key={f} className="block" title={f}>{f.split(/[\/]/).slice(-2).join('/')}</span>) : 'None changed'}</dd>
    </dl>
    {!isMain && worker.status === 'done' && <AgentSynopsis agentId={branch.id} report={worker.last_message ?? null} />}
  </section>;
}

function Caption({ session, events, reduced, now, onPick }: { session: Session; events: ReturnType<typeof liveEvents>; reduced: boolean; now: number; onPick: (agentId: string) => void }) {
  const [live, setLive] = useState(true);
  const [held, setHeld] = useState<string | null>(null);
  const index = live ? 0 : Math.max(0, events.findIndex(e => e.id === held));
  const event = events[index];
  const [expandedEvent, setExpandedEvent] = useState<string | null>(null);
  const expanded = expandedEvent === event?.id;
  const captionText = useMemo(() => event ? markdownToPlainText(event.text) : '', [event?.text]);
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
  const age = event ? Math.max(0, now - Date.parse(event.ts)) : 0;
  return <div className="shrink-0 border-t border-border px-2 py-2" aria-label="What is happening">
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Earlier event" disabled={!older} onClick={() => go(older)}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-3 hover:bg-hover hover:text-text disabled:opacity-30 disabled:hover:bg-transparent"><ChevronLeft size={14} /></button>
      <button type="button" aria-label="Later event" disabled={!newer} onClick={() => go(newer)}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-3 hover:bg-hover hover:text-text disabled:opacity-30 disabled:hover:bg-transparent"><ChevronRight size={14} /></button>
      {event && <span className="ml-1 truncate text-[12px] tabular-nums text-text-3">{index + 1} of {events.length} · {shortAge(age)} ago</span>}
      <button type="button" onClick={() => { setLive(true); setHeld(null); }} aria-pressed={live}
        className={`ml-auto flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px] ${live ? 'text-text' : 'text-text-3 hover:bg-hover hover:text-text'}`}>
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: live ? 'var(--done)' : 'var(--text-3)' }} />Live
      </button>
    </div>
    <div className="relative mt-1 min-h-[44px]">
      <AnimatePresence initial={false} mode="wait">
        {event ? <motion.button key={event.id} type="button" onClick={() => onPick(event.agentId)} title={event.text}
          className="flex w-full items-start gap-2.5 rounded-md px-1.5 py-1.5 text-left text-[13px] leading-[18px] text-text hover:bg-hover focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          initial={reduced ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }} transition={reduced ? { duration: 0 } : { duration: 0.22, ease: leafEase }}>
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-hover">{logo && <BrandLogo kind={logo} size={12} />}</span>
          <span className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${expanded ? 'max-h-60 overflow-y-auto' : 'line-clamp-2'}`}>{captionText}</span>
        </motion.button> : <p key="empty" className="m-0 px-1.5 py-1.5 text-[13px] text-text-3">Nothing has happened yet.</p>}
      </AnimatePresence>
    </div>
    {event && <button type="button" aria-expanded={expanded} onClick={() => setExpandedEvent(expanded ? null : event.id)} className="ml-9 min-h-8 px-1.5 text-[12px] text-text-2 hover:text-text">{expanded ? 'Show less' : 'Show more'}</button>}
    <span className="sr-only" role="status" aria-live={live ? 'polite' : 'off'}>{announcement}</span>
  </div>;
}

/** At most this many workers breathe and carry travelling dots; the rest show a still dot. */
const MAX_ANIMATED = 3;

function Tree({ session, liveId, landscape }: { session: Session; liveId: string | null; landscape: boolean }) {
  const reduced = useReducedMotionLive();
  const [now, setNow] = useState(Date.now);
  const visible = usePageVisible();
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [viewH, setViewH] = useState(0);
  const [expanded, setExpanded] = useState(new Set<string>());
  const [target, setTarget] = useState<{ id: string; focus: boolean } | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef(new Map<string, HTMLElement>());
  const [completed, setCompleted] = useState(() => new Map(Object.values(session.subagents).filter(w => w.status === 'done').map(w => [w.agent_id, Date.parse(w.ended || '') || Date.now() - 4000])));
  useEffect(() => {
    if (!visible) return;
    setNow(Date.now());
    const timer = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    return () => clearInterval(timer);
  }, [visible]);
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
    setViewH(viewport.current.clientHeight);
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width > 0) setWidth(entry.contentRect.width); setViewH(entry.contentRect.height); });
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  // A finished worker keeps its node for four seconds so the ring can settle before it folds away.
  const settling = new Set(Object.values(session.subagents).filter(w => w.status === 'done' && now - (completed.get(w.agent_id) ?? now) < 4000).map(w => w.agent_id));
  const layout = layoutSession(session, { width: width ?? 400, expanded, settling, direction: landscape ? 'right' : 'down' });
  const { width: boundsW, height: boundsH } = layout.bounds;
  const scale = viewH && width ? fitScale(width, viewH, boundsW, boundsH) : 1;
  const offset = centerOffset(viewH, boundsH * scale);
  const offsetX = Math.max(0, ((width ?? 0) - boundsW * scale) / 2);
  const tree = useMemo(() => buildTree(session, { now }), [session, now]);
  const openNode = opened ? layout.nodes.find(n => n.id === opened && !n.summary) : undefined;
  const openBranch = openNode ? tree.byId.get(openNode.id) : undefined;
  useEffect(() => {
    if (!opened) return;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpened(null); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [opened]);
  const events = useMemo(() => flowEvents(session, worker => runsOn(worker).label), [session]);
  // Only the three most recently active working workers loop; a quiet one never does.
  const animated = useMemo(() => new Set(Object.values(session.subagents)
    .filter(w => w.status === 'working' && !activityLabel(w, now).quiet)
    .sort((a, b) => lastActivity(b) - lastActivity(a)).slice(0, MAX_ANIMATED).map(w => w.agent_id)), [session, now]);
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
    const el = viewport.current;
    const pos = landscape ? { left: Math.max(0, node.x * scale + offsetX - (el.clientWidth - node.w * scale) / 2) } : { top: Math.max(0, node.y * scale + offset - (el.clientHeight - node.h * scale) / 2) };
    el.scrollTo({ ...pos, behavior: reduced ? 'instant' : 'smooth' });
    if (target.focus) nodeRefs.current.get(target.id)?.focus({ preventScroll: true });
    setTarget(null);
  }, [target, layout, reduced, landscape, offset, offsetX, scale]);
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
    <div ref={viewport} className={`min-h-0 min-w-0 flex-1 ${landscape ? 'overflow-auto' : 'overflow-x-hidden overflow-y-auto'}`} style={{ overflowAnchor: 'none' }} aria-label="Canopy worker tree">
      {width !== null && <div key={String(reduced)} className="relative" style={{ marginTop: offset, marginLeft: offsetX, height: boundsH * scale, width: boundsW * scale }}>
        <div className="absolute left-0 top-0" style={{ width: boundsW, height: boundsH, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" width={boundsW} height={boundsH}>
          <AnimatePresence>
            {layout.edges.map(edge => {
              const child = workerById.get(edge.to);
              const flowing = !!child && animated.has(edge.to) && !reduced && !foldIds.has(edge.to);
              const id = edgeDomId(edge.id);
              return <g key={edge.id}>
                <motion.path id={id} d={edge.path} fill="none" stroke={DEEP} strokeWidth={1.6} strokeLinecap="round"
                  initial={reduced ? { pathLength: 1, opacity: 0.55 } : { pathLength: 0, opacity: 0.55 }}
                  animate={{ pathLength: 1, opacity: child && isDone(child) ? 0.35 : 0.55 }} exit={{ opacity: 0 }}
                  transition={reduced ? { duration: 0 } : { pathLength: edgeDraw, opacity: leafFade }} />
                {flowing && [0, 1].map(k => <circle key={k} r={2.2} fill="var(--working)" opacity={0.9}>
                  <animateMotion dur="3.2s" begin={`${k * 1.6}s`} repeatCount="indefinite" calcMode="linear"><mpath href={`#${id}`} /></animateMotion>
                </circle>)}
              </g>;
            })}
          </AnimatePresence>
        </svg>
        <AnimatePresence initial={false}>
          {layout.nodes.map((node, i) => <motion.div key={node.id} layout={!reduced} data-agent-id={node.id}
            ref={element => { if (element) nodeRefs.current.set(node.id, element); else nodeRefs.current.delete(node.id); }}
            className="absolute" style={{ left: node.x, top: node.y, width: node.w, height: node.h }}
            initial={reduced ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.985, transition: leafFade }}
            transition={reduced ? { duration: 0 } : { layout: leafSpring, opacity: { ...leafFade, delay: node.id === session.key || node.summary ? 0 : 0.6 }, y: { ...leafFade, delay: node.id === session.key || node.summary ? 0 : 0.6 } }}>
            {node.summary ? <SummaryNode node={node} onToggle={() => toggleSummary(node.summary!.parentId)} />
              : <WorkerNode node={node} index={i} sessionKey={session.key} highlighted={highlighted === node.id || opened === node.id} now={now}
                liveId={node.id === session.key ? liveId : null} onSelect={() => { setHighlighted(highlighted === node.id ? null : node.id); setOpened(opened === node.id ? null : node.id); }} />}
          </motion.div>)}
        </AnimatePresence>
        </div>
      </div>}
    </div>
    {openNode && openBranch && <NodeDetails branch={openBranch} worker={openNode.worker} now={now} onClose={() => setOpened(null)} />}
    <Caption session={session} events={events} reduced={reduced} now={now} onPick={id => reveal(id, false)} />
  </div>;
}

/** liveId is the Canopy session engine id when this chat is one Canopy runs; only those can be stopped here. */
export function Flow({ session, liveId = null, landscape = false }: { session: Session; liveId?: string | null; landscape?: boolean }) {
  return <Tree key={session.key} session={session} liveId={liveId} landscape={landscape} />;
}
