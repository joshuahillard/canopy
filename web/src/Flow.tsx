import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useTransform, type MotionValue } from 'motion/react';
import { ChevronLeft, ChevronRight, MoreHorizontal, X } from 'lucide-react';
import type { Session } from './shared';
import { FIT_EDGE, centerOffset, clampCamera, cameraFor, fitLandscape, fitScale, flowEvents, followBox, layoutSession, type LayoutNode, type Worker } from './flowLayout';
import { pageZoom } from './layout';
import { leafSpring, leafFade, leafEase, edgeDraw, useReducedMotionLive } from './ui/motion';
import { modelInfo, type Engine } from './models';
import { BrandLogo, logoFor, type LogoKind } from './logos';
import { sessionDuration } from './numbers';
import { usePageVisible } from './LeafDrift';
import { stopSession } from './api';
import { sessionTitle } from './sessions';
import { markdownToPlainText } from './markdown';
import { activityLabel, cleanType, clampWords, countTokens, currentStep, failed, lastActivity, liveEvents, plainText, shortAge, tokensLabel, type LiveEvent } from './canopy/live';

import { buildTree, type Branch, type BranchStatus } from './canopy/treeModel';
import { DEEP, VineLeaf } from './canopy/Vine';
import { COLOR, WORD } from './canopy/AgentList';
import { AgentSynopsis } from './canopy/AgentSynopsis';
import { useFullTrails } from './canopy/useFullTrails';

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
const WRAPPERS: Record<string, string> = { codex: 'Codex', cursor: 'Cursor', grok: 'Grok Build', gemini: 'Antigravity', antigravity: 'Antigravity' };
const WRAPPER_LOGO: Record<string, Engine | 'grok'> = { grok: 'grok', codex: 'codex', cursor: 'cursor', gemini: 'antigravity', antigravity: 'antigravity' };
/** CLI wrappers report the launcher model in worker.model. Their prompt names the model doing the work. */
export function runsOn(worker: Worker): { label: string; title: string; logo: LogoKind } {
  const type = 'agent_type' in worker ? worker.agent_type : null;
  const cli = type ? WRAPPERS[type] : undefined;
  if (!cli) return { label: shortModel(worker.model, isDone(worker)), title: worker.model ?? '', logo: logoFor(worker.model) };
  const id = ('prompt' in worker ? worker.prompt : null)?.match(/^Model:\s*([\w.\-\[\]]+)/m)?.[1]?.replace(/\.+$/, '');
  const model = id ? modelInfo(id)?.label ?? id : cli;
  return { label: model, title: `${cli} CLI${id ? ` on ${id}` : ''}, launched by a ${shortModel(worker.model, true)} wrapper`, logo: logoFor(id ?? null, WRAPPER_LOGO[type!]) };
}

const edgeDomId = (id: string) => `canopy-edge-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
/** Variant stage only: delete this flag once one fit style is picked. */
const PAN_PAUSE_MS = 5000;
const DRAG_THRESHOLD = 4;
const rectOf = (n: LayoutNode) => ({ x: n.x, y: n.y, w: n.w, h: n.h });
/** Average glyph width of the 13 px step text; the budget keeps the word-boundary cut on one line. */
const STEP_CHAR_PX = 6.6;
const STEP_INSET = 64;
const stepBudget = (nodeWidth: number) => Math.max(12, Math.floor((nodeWidth - STEP_INSET) / STEP_CHAR_PX) - 1);

interface NodeAction { id: string; label: string; run: () => void | Promise<void>; confirm?: string }

function NodeActions({ name, actions }: { name: string; actions: NodeAction[] }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<NodeAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const gen = useRef(0);
  const close = useCallback((refocus: boolean) => {
    gen.current++;
    setBusy(false);
    setOpen(false);
    setConfirming(null);
    setError('');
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
    const mine = ++gen.current;
    setBusy(true);
    setError('');
    try { await action.run(); } catch (e) {
      if (gen.current !== mine) return;
      setBusy(false);
      setError(e instanceof Error ? e.message : String(e));
      requestAnimationFrame(() => { const a = document.activeElement; if (!a || a === document.body) items.current[0]?.focus(); });
      return;
    }
    if (gen.current !== mine) return;
    setBusy(false);
    close(action.id !== 'steps');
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
      {error && <p role="alert" className="m-0 px-2 py-1 text-[length:var(--fs-meta)] leading-4 text-[var(--stale)]">{error}</p>}
      {confirming
        ? <div className="px-1 py-0.5">
          <p className="m-0 px-1 pb-1.5 text-[12.5px] leading-4 text-text-2">{confirming.confirm}</p>
          <div className="flex gap-1">
            <button ref={el => { items.current[0] = el; }} type="button" role="menuitem" disabled={busy} onClick={() => run(confirming)} className={`${itemClass} justify-center text-[var(--stale)]`}>{busy ? 'Stopping' : 'Stop'}</button>
            <button ref={el => { items.current[1] = el; }} type="button" role="menuitem" onClick={() => close(true)} className={`${itemClass} justify-center`}>Keep</button>
          </div>
        </div>
        : actions.map((action, i) => <Fragment key={action.id}>{action.confirm && <div className="my-1 h-px bg-border" role="separator" />}<button ref={el => { items.current[i] = el; }} type="button" role="menuitem" onClick={() => run(action)} className={itemClass}>{action.label}</button></Fragment>)}
    </div>}
  </div>;
}

/** Placeholder steps carry no information; the node leaves the line out. */
const GENERIC_STEPS = new Set(['Working on the request', 'Ready for the next step', 'Finished', 'No recent update']);
const EDGE_FADE = '24px';
type Cut = { l: boolean; r: boolean; t: boolean; b: boolean };
const fadeGradient = (dir: string, start: boolean, end: boolean) => `linear-gradient(${dir}, ${start ? 'transparent' : 'black'} 0, black ${start ? EDGE_FADE : '0px'}, black calc(100% - ${end ? EDGE_FADE : '0px'}), ${end ? 'transparent' : 'black'} 100%)`;
function fadeStyle(cut: Cut) {
  const layers = [(cut.l || cut.r) && fadeGradient('to right', cut.l, cut.r), (cut.t || cut.b) && fadeGradient('to bottom', cut.t, cut.b)].filter(Boolean).join(', ');
  return { maskImage: layers, WebkitMaskImage: layers, maskComposite: 'intersect', WebkitMaskComposite: 'source-in' } as const;
}

const statusOf = (worker: Worker, now: number): BranchStatus =>
  isDone(worker) ? ('agent_type' in worker && failed(worker) ? 'failed' : 'done') : activityLabel(worker, now).quiet ? 'quiet' : worker.status === 'waiting' ? 'waiting' : 'running';

/** The text a node shows beyond its name; WorkerNode renders it and nodeHeight sizes the box from it. */
function nodeLines(worker: Worker, now: number) {
  const model = runsOn(worker);
  const done = isDone(worker);
  const rawStep = done ? '' : currentStep(worker);
  const stepText = GENERIC_STEPS.has(rawStep) ? '' : rawStep;
  const tokens = countTokens(worker);
  const modelKnown = !!worker.model || model.label !== 'Model unknown' && model.label !== 'Starting' && !!model.title;
  const meta = [modelKnown ? plainText(model.label) : null, sessionDuration(worker, now) >= 1000 ? elapsed(worker, now) : null, tokens > 0 ? tokensLabel(tokens) : null].filter(Boolean).join(' · ');
  return { model, done, stepText, meta, status: statusOf(worker, now) };
}

/** Box height for a node: py-2 (16) + 1px border each side + name line (20) + 18 per extra line. Changes only when a line appears or goes. */
export function nodeHeight(worker: Worker, now: number): number {
  const { stepText, meta } = nodeLines(worker, now);
  return 18 + 20 + (stepText ? 18 : 0) + (meta ? 18 : 0);
}

function WorkerNode({ node, index, sessionKey, highlighted, now, liveId, onSelect }: { node: LayoutNode; index: number; sessionKey: string; highlighted: boolean; now: number; liveId: string | null; onSelect: () => void }) {
  const { worker, name } = node;
  const { model, done, stepText, meta, status } = nodeLines(worker, now);
  const isMain = !('agent_type' in worker);
  const step = clampWords(stepText, stepBudget(node.w));
  const title = isMain ? sessionTitle(worker as Session) : '';
  const label = isMain ? (title && title !== 'New session' ? title : 'Main session') : name;
  const type = isMain ? (worker as Session).host : cleanType((worker as Exclude<Worker, Session>).agent_type);
  const reason = 'reason' in worker ? worker.reason || worker.prompt?.match(/^Reason:\s*(.+)/m)?.[1] : worker.ask;
  const actions: NodeAction[] = [
    { id: 'chat', label: 'Open chat', run: () => { window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: { key: sessionKey } })); } },
    ...(isMain ? [] : [{ id: 'steps', label: 'Show steps', run: () => { window.dispatchEvent(new CustomEvent('canopy:show-agent', { detail: { agentId: node.id, sessionKey } })); } }]),
    ...(isMain && liveId ? [{ id: 'stop', label: 'Stop', confirm: 'Stop this chat? The session ends now.', run: () => stopSession(liveId) }] : []),
  ];
  return <div className="group relative h-full w-full">
    <button type="button" onClick={onSelect}
      className={`cg-glass-sm flex h-full w-full min-w-0 flex-col justify-start overflow-hidden rounded-[var(--r-card)] py-2 pl-7 pr-8 [@media(pointer:coarse)]:pr-14 text-left outline-none hover:border-[var(--border-strong)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${highlighted ? 'border-[var(--border-strong)]' : ''} ${done ? 'opacity-70' : ''}`}
      title={reason ? `Reason: ${plainText(reason)}` : undefined}
      aria-label={[plainText(label), type, meta, stepText, WORD[status]].filter(Boolean).join(', ')}>
      <span className="relative flex items-center gap-2">
        {/* The leaf sits in the left padding gutter, facing right, at the middle of the name line. */}
        <span aria-hidden="true" className="absolute -left-2 top-1/2 h-0 w-0" style={done ? { opacity: 0.6 } : undefined}><VineLeaf facing="right" index={index} running={status === 'running'} failed={status === 'failed'} /></span>
        <span className={`min-w-0 truncate text-[length:var(--fs-title)] font-medium leading-5 ${done ? 'text-text-2' : 'text-text'}`} title={plainText(label)}>{clampWords(plainText(label), Math.floor((node.w - 150) / 7.2))}</span>
        <span className="flex shrink-0 items-center gap-1 text-[length:var(--fs-body)]" style={{ color: COLOR[status] }}><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: COLOR[status] }} />{WORD[status]}</span>
      </span>
      {step && <span className="block truncate text-[length:var(--fs-body)] leading-[18px] text-text" title={stepText}>{step}</span>}
      {meta && <span className="block truncate text-[length:var(--fs-meta)] leading-[18px] text-text-3" title={model.title}>{meta}</span>}
    </button>
    <NodeActions name={plainText(name)} actions={actions} />
  </div>;
}

/** What one opened node did: who, on what, why, where it stands and the files it changed. */
function NodeDetails({ branch, worker, now, onClose }: { branch: Branch; worker: Worker; now: number; onClose: () => void }) {
  const isMain = !('agent_type' in worker);
  const model = runsOn(worker);
  const reason = isMain ? worker.ask : worker.reason || worker.prompt?.match(/^Reason:\s*(.+)/m)?.[1];
  const tokens = countTokens(worker);
  // The summary names the files while the full trail is still loading.
  const files = [...new Set([...('trail_summary' in worker ? worker.trail_summary?.files ?? [] : []), ...branch.tools.filter(t => t.kind === 'edit' && t.text).map(t => t.text)])];
  const rows: [string, string | null][] = [
    ['Worker', `${plainText(branch.name)} · ${isMain ? (worker as Session).host : cleanType((worker as Exclude<Worker, Session>).agent_type)}`],
    ['Model', plainText(model.label)],
    ['Why', reason ? plainText(reason) : null],
    ['Tokens', tokens > 0 ? tokensLabel(tokens) : null],
    ['Elapsed', elapsed(worker, now)],
    ['Step', isDone(worker) ? 'Finished' : currentStep(worker)],
  ];
  return <section data-escape-owner aria-label={`Details for ${plainText(branch.name)}`} className="max-h-[45%] shrink-0 overflow-y-auto border-t border-border px-4 py-2">
    <div className="flex items-baseline gap-2">
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5 text-text">{plainText(branch.name)}</span>
      <span className="shrink-0 text-[13px]" style={{ color: COLOR[branch.status] }}>{WORD[branch.status]}</span>
      <button type="button" aria-label="Close details" onClick={onClose} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-text-3 hover:bg-hover hover:text-text focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"><X size={14} /></button>
    </div>
    <dl className="m-0 mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-[13px] leading-[1.45]">
      {rows.filter(([, value]) => value).map(([label, value]) => <div key={label} className="contents"><dt className="text-text-3">{label}</dt><dd className="m-0 min-w-0 break-words text-text-2">{value}</dd></div>)}
      <dt className="text-text-3">Files</dt>
      <dd className="m-0 min-w-0 break-words text-text-2">{files.length ? files.map(f => <span key={f} className="block" title={f}>{f.split(/[\\/]/).slice(-2).join('/')}</span>) : 'None changed'}</dd>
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

type Camera = { cx: MotionValue<number>; cy: MotionValue<number>; cs: MotionValue<number> };
/** Landscape: one camera transform. Portrait: the original scaled box inside a scrolling viewport. */
/** Shifts the main session so it stays on screen while the camera pans a graph taller than the box. */
function useMainShift(cy: MotionValue<number>, cs: MotionValue<number>, node: { y: number; h: number } | undefined, viewH: number, on: boolean) {
  return useTransform(() => {
    if (!on || !node) return 0;
    const s = cs.get(), top = (FIT_EDGE - cy.get()) / s, bottom = (viewH - FIT_EDGE - cy.get()) / s - node.h;
    return Math.min(Math.max(node.y, top), Math.max(top, bottom)) - node.y;
  });
}

/** An edge leaving the main session follows its shift: start point and first control point move with it. */
function shiftedPath(path: string, dy: number) {
  const n = path.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
  return `M ${n[0]} ${n[1] + dy} C ${n[2]} ${n[3] + dy}, ${n[4]} ${n[5]}, ${n[6]} ${n[7]}`;
}

function MainEdgePath({ id, path, shift, opacity }: { id: string; path: string; shift: MotionValue<number>; opacity: number }) {
  const d = useTransform(shift, dy => shiftedPath(path, dy));
  return <motion.path id={id} d={d} fill="none" stroke={DEEP} strokeWidth={1.6} strokeLinecap="round" opacity={opacity} />;
}

function Stage({ landscape, camera, reduced, offset, offsetX, scale, boundsW, boundsH, children }: { landscape: boolean; camera: Camera; reduced: boolean; offset: number; offsetX: number; scale: number; boundsW: number; boundsH: number; children: ReactNode }) {
  if (landscape) return <motion.div data-follow-camera className="absolute left-0 top-0 [contain:paint]" style={{ x: camera.cx, y: camera.cy, scale: camera.cs, originX: 0, originY: 0, width: boundsW, height: boundsH }}>{children}</motion.div>;
  return <div key={String(reduced)} className="relative" style={{ marginTop: offset, marginLeft: offsetX, height: boundsH * scale, width: boundsW * scale }}>
    <div className="absolute left-0 top-0" style={{ width: boundsW, height: boundsH, transform: `scale(${scale})`, transformOrigin: 'top left' }}>{children}</div>
  </div>;
}

function Tree({ session: sent, liveId, landscape }: { session: Session; liveId: string | null; landscape: boolean }) {
  const reduced = useReducedMotionLive();
  const session = useFullTrails(sent) ?? sent;
  const [now, setNow] = useState(Date.now);
  const visible = usePageVisible();
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [viewH, setViewH] = useState(0);
  const [target, setTarget] = useState<{ id: string; focus: boolean } | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    if (!visible) return;
    setNow(Date.now());
    const timer = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    return () => clearInterval(timer);
  }, [visible]);
  useLayoutEffect(() => {
    // Measure before first paint so a saved panel width never overflows for a frame.
    if (!viewport.current) return;
    setWidth(viewport.current.clientWidth || null);
    setViewH(viewport.current.clientHeight);
    const observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width > 0) setWidth(entry.contentRect.width); setViewH(entry.contentRect.height); });
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  const view = { w: width ?? 0, h: viewH };
  const fit = landscape && width && viewH ? fitLandscape(session, view, { heightOf: w => nodeHeight(w, now) }) : null;
  const layout = fit?.layout ?? layoutSession(session, { width: width ?? 400, direction: landscape ? 'right' : 'down' });
  const { width: boundsW, height: boundsH } = layout.bounds;
  const scale = fit ? fit.scale : viewH && width ? fitScale(width, viewH, boundsW, boundsH) : 1;
  const offset = centerOffset(viewH, boundsH * scale);
  const offsetX = Math.max(0, ((width ?? 0) - boundsW * scale) / 2);
  const fits = fit?.fits ?? true;
  const cx = useMotionValue(0);
  const cy = useMotionValue(0);
  const cs = useMotionValue(1);
  const latest = useRef({ fit, layout, view, scale });
  latest.current = { fit, layout, view, scale };
  const pausedUntil = useRef(0);
  const pauseTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const placed = useRef(false);
  const lastView = useRef('');
  const moves = useRef<{ stop: () => void }[]>([]);
  const drag = useRef<{ sx: number; sy: number; x0: number; y0: number; active: boolean } | null>(null);
  const [resume, setResume] = useState(0);
  const [grabbing, setGrabbing] = useState(false);
  const [cut, setCut] = useState<Cut>({ l: false, r: false, t: false, b: false });
  useEffect(() => {
    if (!landscape) return;
    const update = () => {
      const { view: v, layout: l } = latest.current;
      const s = cs.get();
      const next = { l: cx.get() < -1, r: cx.get() + l.bounds.width * s > v.w + 1, t: cy.get() < -1, b: cy.get() + l.bounds.height * s > v.h + 1 };
      setCut(prev => (prev.l === next.l && prev.r === next.r && prev.t === next.t && prev.b === next.b ? prev : next));
    };
    update();
    const stops = [cx, cy, cs].map(m => m.on('change', update));
    return () => stops.forEach(stop => stop());
  }, [landscape, cx, cy, cs, scale, boundsW, boundsH, width, viewH]);
  const working = landscape ? layout.nodes.filter(n => { const st = statusOf(n.worker, now); return st === 'running' || st === 'waiting'; }).map(n => n.id) : [];
  const workingKey = working.join('\n');
  const layoutKey = `${scale.toFixed(3)}|${boundsW}|${boundsH}|${layout.nodes.length}|${fits}`;
  const go = useCallback((t: { x: number; y: number }, s: number, quick: boolean) => {
    moves.current.forEach(m => m.stop());
    moves.current = [];
    if (reduced || !placed.current) { cx.set(t.x); cy.set(t.y); cs.set(s); placed.current = true; return; }
    const transition = quick ? { duration: 0.2, ease: leafEase } : leafSpring;
    moves.current = [animate(cx, t.x, transition), animate(cy, t.y, transition), animate(cs, s, transition)];
  }, [reduced, cx, cy, cs]);
  const pause = useCallback(() => {
    pausedUntil.current = Date.now() + PAN_PAUSE_MS;
    clearTimeout(pauseTimer.current);
    pauseTimer.current = setTimeout(() => setResume(n => n + 1), PAN_PAUSE_MS);
  }, []);
  useEffect(() => () => clearTimeout(pauseTimer.current), []);
  useEffect(() => {
    const L = latest.current;
    if (!landscape || !L.fit) return;
    const viewKey = `${L.view.w}|${L.view.h}`;
    const quick = viewKey !== lastView.current;
    lastView.current = viewKey;
    if (L.fit.fits) { go(L.fit.offset, L.scale, quick); return; }
    if (Date.now() < pausedUntil.current) {
      if (quick) go(clampCamera({ x: cx.get(), y: cy.get() }, L.view, L.scale, L.layout.bounds), L.scale, true);
      return;
    }
    const ids = workingKey ? workingKey.split('\n') : [];
    const nodes = L.layout.nodes;
    const working = nodes.filter(n => ids.includes(n.id));
    // Follow the agents doing the steps: a working parent is only dispatching, so its working children win.
    const doers = working.filter(n => !working.some(k => k !== n && (k.parentId === n.id || n.id === nodes[0].id)));
    const recent = [...doers].sort((a, b) => lastActivity(b.worker) - lastActivity(a.worker))[0];
    go(cameraFor(followBox(nodes, doers.map(n => n.id)), L.view, L.scale, L.layout.bounds, recent ? rectOf(recent) : null), L.scale, quick);
  }, [landscape, workingKey, layoutKey, width, viewH, resume, go, cx, cy]);
  useEffect(() => {
    const el = viewport.current;
    if (!landscape || !el) return;
    const wheel = (event: WheelEvent) => {
      const L = latest.current;
      if (!L.fit || L.fit.fits) return;
      event.preventDefault();
      const dx = event.shiftKey ? event.deltaY || event.deltaX : event.deltaX;
      const dy = event.shiftKey ? 0 : event.deltaY;
      moves.current.forEach(m => m.stop());
      const next = clampCamera({ x: cx.get() - dx, y: cy.get() - dy }, L.view, L.scale, L.layout.bounds);
      cx.set(next.x); cy.set(next.y);
      pause();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [landscape, cx, cy, pause]);
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!landscape || fits || event.button !== 0 || (event.target as Element).closest('button')) return;
    drag.current = { sx: event.clientX, sy: event.clientY, x0: cx.get(), y0: cy.get(), active: false };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const z = pageZoom();
    const dx = (event.clientX - d.sx) / z;
    const dy = (event.clientY - d.sy) / z;
    if (!d.active) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      d.active = true;
      setGrabbing(true);
      event.currentTarget.setPointerCapture(event.pointerId);
      moves.current.forEach(m => m.stop());
    }
    const L = latest.current;
    const next = clampCamera({ x: d.x0 + dx, y: d.y0 + dy }, L.view, L.scale, L.layout.bounds);
    cx.set(next.x); cy.set(next.y);
    pause();
  };
  const endDrag = () => { drag.current = null; setGrabbing(false); };
  const tree = useMemo(() => buildTree(session, { now }), [session, now]);
  const openNode = opened ? layout.nodes.find(n => n.id === opened) : undefined;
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
    setHighlighted(id);
    setTarget({ id, focus });
  }, []);
  useEffect(() => {
    if (!target) return;
    const node = layout.nodes.find(n => n.id === target.id);
    if (!node || !viewport.current) return;
    if (landscape) {
      if (!fits) { pause(); go(cameraFor(rectOf(node), view, scale, layout.bounds), scale, false); }
      if (target.focus) nodeRefs.current.get(target.id)?.focus({ preventScroll: true });
      setTarget(null);
      return;
    }
    const el = viewport.current;
    const pos = landscape ? { left: Math.max(0, node.x * scale + offsetX - (el.clientWidth - node.w * scale) / 2) } : { top: Math.max(0, node.y * scale + offset - (el.clientHeight - node.h * scale) / 2) };
    el.scrollTo({ ...pos, behavior: reduced ? 'instant' : 'smooth' });
    if (target.focus) nodeRefs.current.get(target.id)?.focus({ preventScroll: true });
    setTarget(null);
  }, [target, layout, reduced, landscape, offset, offsetX, scale, fits, view.w, view.h, go, pause]);
  useEffect(() => {
    const highlight = (event: Event) => setHighlighted((event as CustomEvent<{ agentId: string | null }>).detail.agentId);
    window.addEventListener('canopy:highlight', highlight);
    return () => window.removeEventListener('canopy:highlight', highlight);
  }, []);
  const workerById = new Map(layout.nodes.map(n => [n.id, n.worker]));
  const mainNode = layout.nodes.find(n => n.id === session.key);
  // Only a graph that pans vertically pins the main session; one that fits never moves it.
  const pinMain = landscape && !fits && !!mainNode && mainNode.h > 0 && (fit?.layout.bounds.height ?? 0) * scale > viewH;
  const mainShift = useMainShift(cy, cs, mainNode, viewH, pinMain);
  return <div className="flex h-full min-h-0 min-w-0 flex-col">
    <div ref={viewport} className={`min-h-0 min-w-0 flex-1 ${landscape ? 'relative overflow-hidden [contain:paint] [overflow:clip]' : 'overflow-x-hidden overflow-y-auto'}`} style={{ overflowAnchor: 'none', cursor: landscape && !fits ? (grabbing ? 'grabbing' : 'grab') : undefined, ...(landscape && !fits && (cut.l || cut.r || cut.t || cut.b) ? fadeStyle(cut) : {}) }} aria-label="Canopy worker tree"
      {...(landscape ? { 'data-follow-viewport': '', 'data-fits': String(fits), onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag } : {})}>
      {width !== null && <Stage landscape={landscape} camera={{ cx, cy, cs }} reduced={reduced} offset={offset} offsetX={offsetX} scale={scale} boundsW={boundsW} boundsH={boundsH}>
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" width={boundsW} height={boundsH}>
          <AnimatePresence>
            {layout.edges.map(edge => {
              const child = workerById.get(edge.to);
              const flowing = !!child && animated.has(edge.to) && !reduced;
              const id = edgeDomId(edge.id);
              const opacity = child && isDone(child) ? 0.35 : 0.55;
              return <g key={edge.id}>
                {pinMain && edge.from === session.key ? <MainEdgePath id={id} path={edge.path} shift={mainShift} opacity={opacity} /> : <motion.path id={id} fill="none" stroke={DEEP} strokeWidth={1.6} strokeLinecap="round"
                  initial={reduced ? { d: edge.path, pathLength: 1, opacity: 0.55 } : { d: edge.path, pathLength: 0, opacity: 0.55 }}
                  animate={{ d: edge.path, pathLength: 1, opacity }} exit={{ opacity: 0 }}
                  transition={reduced ? { duration: 0 } : { pathLength: edgeDraw, opacity: leafFade, d: { duration: 0.35, ease: leafEase } }} />}
                {flowing && [0, 1].map(k => <circle key={k} r={2.2} fill="var(--working)" opacity={0.9}>
                  <animateMotion dur="3.2s" begin={`${k * 1.6}s`} repeatCount="indefinite" calcMode="linear"><mpath href={`#${id}`} /></animateMotion>
                </circle>)}
              </g>;
            })}
          </AnimatePresence>
        </svg>
        <AnimatePresence initial={false}>
          {layout.nodes.map((node, i) => {
            const delay = node.id === session.key ? 0 : 0.6;
            const place = { x: node.x, y: node.y, width: node.w, height: node.h };
            return <motion.div key={node.id} data-agent-id={node.id}
              ref={element => { if (element) nodeRefs.current.set(node.id, element); else nodeRefs.current.delete(node.id); }}
              className="absolute"
              {...(landscape
                ? { style: { left: 0, top: 0 }, initial: reduced ? place : { ...place, opacity: 0 }, animate: { ...place, opacity: 1 },
                  exit: reduced ? { opacity: 0 } : { opacity: 0, transition: leafFade },
                  transition: reduced ? { duration: 0 } : { x: leafSpring, y: leafSpring, width: leafSpring, height: leafSpring, opacity: { ...leafFade, delay } } }
                : { layout: !reduced, style: { left: node.x, top: node.y, width: node.w, height: node.h },
                  initial: reduced ? false : { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 },
                  exit: reduced ? { opacity: 0 } : { opacity: 0, scale: 0.985, transition: leafFade },
                  transition: reduced ? { duration: 0 } : { layout: leafSpring, opacity: { ...leafFade, delay }, y: { ...leafFade, delay } } })}>
              <motion.div className="h-full w-full" style={node.id === session.key ? { y: mainShift } : undefined}>
                <WorkerNode node={node} index={i} sessionKey={session.key} highlighted={highlighted === node.id || opened === node.id} now={now}
                  liveId={node.id === session.key ? liveId : null} onSelect={() => { setHighlighted(highlighted === node.id ? null : node.id); setOpened(opened === node.id ? null : node.id); }} />
              </motion.div>
            </motion.div>;
          })}
        </AnimatePresence>
      </Stage>}
    </div>
    {openNode && openBranch && <NodeDetails branch={openBranch} worker={openNode.worker} now={now} onClose={() => setOpened(null)} />}
    <Caption session={session} events={events} reduced={reduced} now={now} onPick={id => reveal(id, false)} />
  </div>;
}

/** liveId is the Canopy session engine id when this chat is one Canopy runs; only those can be stopped here. */
export function Flow({ session, liveId = null, landscape = false }: { session: Session; liveId?: string | null; landscape?: boolean }) {
  return <Tree key={session.key} session={session} liveId={liveId} landscape={landscape} />;
}
