import { Shimmer } from './ui/Shimmer';
import { memo, startTransition, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { ArrowDown, Bot, ChevronRight, FileDiff, FileText, Network, Pencil, Pin, Search, Send, Square, Star, Terminal, Wrench, X } from 'lucide-react';
import { AnimatePresence, motion, type Variants } from 'motion/react';
import type { Session, State, Subagent } from './shared';
import { Button, IconButton } from './ui';
import { leafEase, useReducedMotionLive } from './ui/motion';
import { liveIdFromKey, liveKey, updateSession, type LiveSessionInfo, type PermissionMode } from './api';
import { ChatVaultButtons } from './vault/ChatVaultButtons'; // board lane
import { ChatBoardButton } from './board/ChatBoardButton'; // board lane
import { COMMAND_EVENT } from './useShortcuts';
import { useLiveSessions, useSession, useSessionHistory, useTitles, type SessionHistory, type ChatItem, type PendingPermission, type SessionHandle } from './useSession';
import { SessionPickers } from './NewSession';
import { Markdown, markdownStyles } from './markdown';
import { cleanTitle } from './sessions';
import { completeTrail, dispatchTask } from './trailText';
import { toolOutputText } from './toolOutput';
import { ChatActions, isAutomaticContinuation } from './chatActions';
import { Vine, VineLeaf, seedOf, useVineLayout } from './canopy/Vine';
import { LeafDrift, usePageVisible } from './LeafDrift';
import { chatTotals } from './numbers';
import { useMessageJump } from './qol/useJump';
import { messageLink } from './qol/search';
import { setMark, useChatMarks } from './qol/chatMarks';
import { markSeen } from './qol/unread';
import { loadDraft, saveDraft } from './qol/drafts';
import { ExportMenu } from './qol/ExportMenu';
import { useSlashPrompts } from './qol/SlashPrompts';
import { useFileMentions } from './qol/FileMentions';
import { FilesPanel } from './qol/FilesPanel';
import { FindBar } from './qol/FindBar';
import { stepTurn } from './qol/turns';
import type { ExportMeta, ExportRow } from './qol/exportChat';
import { localHost } from './machines';
import { ComposerDuck, useDuckColor } from './mascot/Duck';

const basename = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
const record = (input: unknown): Record<string, unknown> => input && typeof input === 'object' ? input as Record<string, unknown> : {};
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);
const reasonOf = (prompt: string) => /^\s*Reason:\s*(.+)/i.exec(prompt)?.[1]?.trim();

type Step = { name: string; input: unknown; output: string | null; isError?: boolean; nested?: DispatchRow };
export function stepLabel(step: Step): { label: string; verb: string; noun: string } {
  const input = record(step.input);
  const fallback = typeof step.input === 'string' && step.input !== step.name ? step.input : '';
  const field = (...names: string[]) => {
    for (const name of names) {
      const value = input[name] ?? record(input.message)[name];
      if (typeof value === 'string' && value.trim()) return value;
      if (input._truncated && typeof input.text === 'string') {
        const match = new RegExp(`"${name}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(input.text);
        if (match) { try { return JSON.parse(match[1]) as string; } catch { /* incomplete saved JSON */ } }
      }
    }
    return undefined;
  };
  const name = (step.name ?? '').replace(/^mcp__.*?__/, '');
  if (name === 'Bash') {
    // Live steps carry the server's summary ("Ran npx tsc"); a raw command stays as typed.
    const description = field('description')?.replace(/^(?:run|ran)\s+/i, '');
    const text = description || field('command') || (fallback ?? '').replace(/^Ran /, '') || 'command';
    return { label: `Ran ${text}`, verb: 'Ran', noun: 'command' };
  }
  if (['Read', 'Edit', 'Write'].includes(name)) {
    const verb = name === 'Read' ? 'Read' : name === 'Edit' ? 'Edited' : 'Wrote';
    return { label: `${verb} ${basename(field('file_path', 'path') || fallback || 'file')}`, verb, noun: 'file' };
  }
  if (name === 'Grep' || name === 'Glob') return { label: `Searched ${field('pattern') || basename(field('file_path', 'path') || fallback) || 'files'}`, verb: 'Ran', noun: 'search' };
  if (name === 'SendMessage') {
    const recipient = field('to', 'recipient', 'target', 'recipient_id') || 'recipient not saved';
    const subject = field('summary', 'subject', 'content', 'message');
    return { label: `Messaged ${recipient}${subject ? `: ${subject}` : ' (subject not saved)'}`, verb: 'Sent', noun: 'message' };
  }
  if (/screenshot/i.test(name)) return { label: 'Took a screenshot', verb: 'Took', noun: 'screenshot' };
  if (/^(browser_)?click$/.test(name)) return { label: 'Clicked', verb: 'Made', noun: 'click' };
  if (/^(browser_)?navigate$/.test(name)) return { label: 'Opened page', verb: 'Opened', noun: 'page' };
  if (name === 'browser_resize') return { label: 'Resized browser', verb: 'Resized', noun: 'window' };
  const words = (name ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_+/g, ' ').toLowerCase();
  return { label: `Used ${words}`, verb: 'Ran', noun: 'tool' };
}

function groupLabel(steps: Step[]): string {
  if (steps.length === 1) return stepLabel(steps[0]).label;
  const counts = new Map<string, { verb: string; noun: string; count: number }>();
  for (const step of steps) {
    const { verb, noun } = stepLabel(step);
    const key = `${verb} ${noun}`;
    const entry = counts.get(key);
    if (entry) entry.count++;
    else counts.set(key, { verb, noun, count: 1 });
  }
  return [...counts.values()].map(({ verb, noun, count }, i) => `${i ? verb.toLowerCase() : verb} ${count} ${noun}${count === 1 ? '' : noun === 'search' ? 'es' : 's'}`).join(', ');
}
type DispatchRow = Extract<Row, { kind: 'dispatch' }>;
type Row =
  | { kind: 'message'; key: string; ts?: string; text: string; mine: boolean; streaming?: boolean; captureLimited?: boolean }
  | { kind: 'continuation'; key: string }
  | { kind: 'tools'; key: string; steps: Step[] }
  | { kind: 'dispatch'; key: string; agentId?: string; agentType: string; task: string; reason: string; steps: Step[]; result?: string }
  | { kind: 'error'; key: string; text: string };

function appendTool(rows: Row[], key: string, step: Step) {
  if (step.name === 'ToolSearch') return;
  const last = rows.at(-1);
  if (last?.kind === 'tools' && stepLabel(last.steps[0]).noun === stepLabel(step).noun && stepLabel(last.steps[0]).verb === stepLabel(step).verb) last.steps.push(step);
  else rows.push({ kind: 'tools', key, steps: [step] });
}

function matchAgent(agents: Subagent[], prompt: string): Subagent | undefined {
  const found = agents.findIndex((a) => !!prompt && (a.prompt?.startsWith(prompt) || (reasonOf(prompt) && a.reason === reasonOf(prompt))));
  return found < 0 ? undefined : agents.splice(found, 1)[0];
}

// A worker's own tool calls and closing reply, read from its trail, so a dispatch can open onto its work.
function agentWork(agent: Subagent | undefined, all: Subagent[]): { steps: Step[]; result?: string } {
  const trail = agent?.trail ?? [];
  const crew = all.filter(a => a.parent === agent?.agent_id);
  const done = new Map(trail.filter(t => t.kind === 'tool_done' && t.tool_use_id).map(t => [t.tool_use_id, t.text]));
  const steps = trail.filter(t => t.kind === 'tool' && t.tool_name !== 'ToolSearch').map(t => {
    const output = t.tool_use_id ? done.get(t.tool_use_id) : undefined;
    const step: Step = { name: t.tool_name || 'Tool', input: t.text, output: output === undefined ? (agent?.ended ? '' : null) : toolOutputText(output) };
    if (t.tool_name === 'Agent' || t.tool_name === 'Task') {
      const worker = matchAgent(crew, t.text) ?? crew.shift();
      if (worker) step.nested = { kind: 'dispatch', key: `${worker.agent_id}`, agentId: worker.agent_id, agentType: worker.agent_type || 'agent', task: dispatchTask([worker.description], t.text), reason: worker.reason || reasonOf(t.text) || 'No Reason provided', ...agentWork(worker, all) };
    }
    return step;
  });
  const result = trail.filter(t => (t.kind === 'end' || t.kind === 'message') && t.text.trim()).at(-1)?.text;
  return { steps, result };
}

function conversationRows(items: ChatItem[] | null, session: Session | null, history: SessionHistory): Row[] {
  const rows: Row[] = [];
  const message = (key: string, text: string, mine: boolean, streaming = false, captureLimited = false, ts?: string) => {
    if (!text.trim() || /^(?:assistant|user|you):\s*$/i.test(text.trim())) return;
    if (mine && isAutomaticContinuation(text)) {
      if (rows.at(-1)?.kind !== 'continuation') rows.push({ kind: 'continuation', key });
    } else rows.push({ kind: 'message', key, ts, text, mine, streaming, captureLimited });
  };
  const all = Object.values(session?.subagents ?? {}).sort((a, b) => a.started.localeCompare(b.started));
  const crewOf = new Set(all.map(a => a.agent_id));
  const agents = all.filter(a => !crewOf.has(a.parent));
  const dispatches = new Set<string>();
  if (items) {
    for (const item of items) {
      if (item.kind === 'user' || item.kind === 'assistant') message(item.key, item.text, item.kind === 'user', item.kind === 'assistant' && item.streaming, false, item.ts);
      else if (item.kind === 'tool') {
        if (item.name === 'Agent' || item.name === 'Task') {
          const dispatchId = item.id || `${item.ts}:${JSON.stringify(item.input)}`;
          if (dispatches.has(dispatchId)) continue;
          dispatches.add(dispatchId);
          const input = record(item.input);
          const prompt = typeof input.prompt === 'string' ? input.prompt : '';
          const agent = matchAgent(agents, prompt);
          rows.push({ kind: 'dispatch', key: item.key, agentId: agent?.agent_id, agentType: agent?.agent_type || String(input.subagent_type ?? input.agent_type ?? 'agent'), task: dispatchTask([agent?.description, input.description, input.task_name], prompt), reason: agent?.reason || reasonOf(prompt) || 'No Reason provided', ...agentWork(agent, all) });
        } else appendTool(rows, item.key, { name: item.name, input: item.input, output: item.result ? toolOutputText(item.result.content) : null, isError: item.result?.isError });
      } else if (item.kind === 'error' || (item.kind === 'result' && item.isError)) rows.push({ kind: 'error', key: item.key, text: item.kind === 'error' ? item.message : item.text || 'The turn failed.' });
    }
    return rows;
  }
  const trail = completeTrail(session?.trail ?? [], history.events, history.texts);
  const results = new Map(trail.filter((t) => t.kind === 'tool_done' && t.tool_use_id).map((t) => [t.tool_use_id, t.text]));
  const toolTexts = new Map(trail.filter((t) => t.kind === 'tool' && t.tool_use_id && (t.tool_name === 'Agent' || t.tool_name === 'Task')).map((t) => [t.tool_use_id, t.text]));
  trail.forEach((item, index) => {
    const key = `${index}-${item.ts}`;
    if (item.kind === 'ask' || item.kind === 'say' || item.kind === 'message') message(key, item.text, item.kind === 'ask', false, 'captureLimited' in item && !!item.captureLimited, item.ts);
    else if (item.kind === 'dispatch') {
      const dispatchId = item.tool_use_id || `${item.ts}:${item.text}`;
      if (dispatches.has(dispatchId)) return;
      dispatches.add(dispatchId);
      const input = record(item.tool_use_id ? history.tools.get(item.tool_use_id)?.tool_input : undefined);
      const agent = matchAgent(agents, item.text);
      rows.push({ kind: 'dispatch', key, agentId: agent?.agent_id, agentType: agent?.agent_type || String(input.subagent_type || input.agent_type || 'agent'), task: dispatchTask([agent?.description, input.description, input.task_name, toolTexts.get(item.tool_use_id)], item.text), reason: agent?.reason || reasonOf(item.text) || 'No Reason provided', ...agentWork(agent, all) });
    } else if (item.kind === 'tool' && item.tool_name !== 'Agent' && item.tool_name !== 'Task') {
      const event = item.tool_use_id ? history.tools.get(item.tool_use_id) : undefined;
      const response = record(event?.tool_response);
      const output = event?.tool_response;
      const saved = item.tool_use_id ? results.get(item.tool_use_id) : undefined;
      const isError = event?.event === 'PostToolUseFailure' || response.is_error === true || response.isError === true || response.success === false || (typeof response.exit_code === 'number' && response.exit_code !== 0);
      appendTool(rows, key, { name: item.tool_name || 'Tool', input: event?.tool_input ?? item.text, output: output !== undefined ? toolOutputText(output) : saved !== undefined ? toolOutputText(saved) : isError ? 'Tool failed.' : session?.status === 'working' ? null : '', isError });
    }
  });
  return rows;
}

// Turns rise into place with a small lift and a calm fade.
const rise: Variants = {
  hidden: { opacity: 0, y: 6 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.45, ease: leafEase } },
};

function Settle({ children, className, enter = true }: { children: ReactNode; className?: string; enter?: boolean }) {
  const reduced = useReducedMotionLive();
  return <motion.div variants={rise} initial={reduced || !enter ? false : 'hidden'} animate={reduced ? { opacity: 1, y: 0, transition: { duration: 0 } } : 'shown'} className={className}>{children}</motion.div>;
}

// Keep measuring after streaming ends so the final code block can finish settling.
function Grow({ children }: { children: ReactNode }) {
  const reduced = useReducedMotionLive();
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = inner.current;
    if (reduced || !element) { setHeight(null); return; }
    const measure = () => setHeight(element.getBoundingClientRect().height);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [reduced]);
  return <motion.div initial={false} animate={{ height: reduced ? 'auto' : height ?? 'auto' }} transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 240, damping: 32, mass: 0.8 }} className={reduced || height === null ? undefined : 'overflow-hidden'}>
    <div ref={inner} className="flow-root">{children}</div>
  </motion.div>;
}

// Three small leaves blow across beside the Working label, one after another.
const LEAF = 'M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z';
function WorkingLeaves() {
  const reduced = useReducedMotionLive();
  const visible = usePageVisible();
  if (reduced || !visible) return null;
  return <span aria-hidden data-working-leaves className="relative inline-block h-4 w-28 overflow-hidden">
    {(['var(--accent-text)', 'var(--done)', 'var(--accent-fill)'] as const).map((color, i) => <motion.svg key={i} width={11} height={11} viewBox="2 7 10 10" focusable="false" className="absolute top-0.5"
      initial={{ x: -14, y: 0, rotate: -30, opacity: 0 }}
      animate={{ x: [-14, 40, 120], y: [0, -3, 2], rotate: [-30, 40, 160], opacity: [0, 0.9, 0] }}
      transition={{ duration: 2.6, ease: 'easeInOut', repeat: Infinity, delay: i * 0.85, times: [0, 0.5, 1] }}><path d={LEAF} fill={color} /></motion.svg>)}
  </span>;
}

function Disclosure({ label, children, className, anchor, onHover }: { label: ReactNode; children: ReactNode; className?: string; anchor?: 'rail' | 'step'; onHover?: (on: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotionLive();
  const id = useId();
  return <div className={className} data-vine-child={anchor === 'step' || undefined}>
    <button type="button" aria-expanded={open} aria-controls={id} data-rail-anchor={anchor === 'rail' || undefined} data-step-anchor={anchor === 'step' || undefined} onClick={() => setOpen(!open)}
      onMouseEnter={onHover && (() => onHover(true))} onMouseLeave={onHover && (() => onHover(false))} onFocus={onHover && (() => onHover(true))} onBlur={onHover && (() => onHover(false))}
      className="relative flex min-h-9 w-full items-center gap-2 rounded-[var(--radius-s)] py-1.5 text-left hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text">
      {label}
      {reduced ? <span className="ml-auto inline-flex shrink-0" style={{ transform: `rotate(${open ? 90 : 0}deg)` }}><ChevronRight size={13} aria-hidden /></span>
        : <motion.span className="ml-auto inline-flex shrink-0" animate={{ rotate: open ? 90 : 0 }} transition={{ duration: 0.28, ease: leafEase }}><ChevronRight size={13} aria-hidden /></motion.span>}
    </button>
    <AnimatePresence initial={false}>
      {open && <motion.div id={id} initial={reduced ? false : { height: 0, opacity: 0, overflow: 'hidden' }} animate={{ height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }}
        exit={{ height: 0, opacity: 0, overflow: 'hidden' }} transition={{ duration: reduced ? 0 : 0.28, ease: leafEase }}>
        {children}
      </motion.div>}
    </AnimatePresence>
  </div>;
}

// An opened level grows a branch off its parent row's leaf: it bends right, indents BRANCH px and runs down
// beside every child row (data-vine-child), each with its own leaf.
const BRANCH = 22;
function Branch({ children, seed, busy, deps }: { children: ReactNode; seed: number; busy: boolean; deps: unknown[] }) {
  const container = useRef<HTMLDivElement>(null);
  const layout = useVineLayout(container, '', deps, true);
  return <div ref={container} data-vine-branch className="relative pb-2 text-[var(--text-meta)] text-text-2" style={{ marginLeft: BRANCH }}>
    {layout && <Vine layout={layout} seed={seed} busy={busy} branch={BRANCH} />}
    {children}
  </div>;
}

// Plain-text output beside the branch. It scrolls past a max height; the branch runs down its whole box.
function Output({ step, index }: { step: Step; index: number }) {
  return <div data-vine-child data-vine-block className="relative">
    <span aria-hidden className="absolute left-0 top-[13px] h-0 w-0"><VineLeaf index={index} running={step.output === null} failed={step.isError} /></span>
    <pre data-step-output className={`max-h-80 overflow-auto whitespace-pre-wrap break-words py-1.5 text-[13px] leading-[1.55] [overflow-anchor:none] [font-family:ui-monospace,monospace] ${step.isError ? 'text-stale' : ''}`}>{step.output === null ? 'Waiting for output.' : step.output || 'No output.'}</pre>
  </div>;
}

function VineBranch({ steps, result, busy, single }: { steps: Step[]; result?: string; busy: boolean; single?: boolean }) {
  const seed = useMemo(() => seedOf(JSON.stringify(steps[0]?.input ?? result ?? '')), [steps, result]);
  const running = busy && steps.some(s => s.output === null);
  if (single) return <Branch seed={seed} busy={running} deps={[steps]}><Output step={steps[0]} index={1} /></Branch>;
  return <Branch seed={seed} busy={running} deps={[steps, result]}>
    {steps.map((step, i) => step.nested ? <DispatchLine key={i} row={step.nested} index={i + 1} busy={busy} anchor="step" /> : <Disclosure key={i} anchor="step" className={stepLabel(step).noun === 'command' ? '[font-family:ui-monospace,monospace]' : undefined}
      label={<><VineLeaf index={i + 1} running={busy && step.output === null} failed={step.isError} /><span className="min-w-0 break-words">{busy && step.output === null ? <Shimmer text={stepLabel(step).label}>{stepLabel(step).label}</Shimmer> : stepLabel(step).label}{step.isError ? ' · Failed' : ''}</span></>}>
      <Branch seed={seedOf(`${seed}:${i}`)} busy={busy && step.output === null} deps={[step.output]}><Output step={step} index={i + 1} /></Branch>
    </Disclosure>)}
    {result && <div data-vine-child data-vine-block className="relative py-1.5 text-text">
      <span aria-hidden className="absolute left-0 top-[18px] h-0 w-0"><VineLeaf index={steps.length + 1} /></span>
      <span className="mb-1 block text-text-3">Result</span>
      <div className="max-h-80 overflow-auto"><Markdown text={result} /></div>
    </div>}
  </Branch>;
}

function ToolSteps({ steps, busy, index }: { steps: Step[]; busy: boolean; index: number }) {
  const label = groupLabel(steps);
  const failed = steps.filter((s) => s.isError).length;
  const running = busy && steps.some(s => s.output === null);
  const noun = stepLabel(steps[0]).noun;
  const Icon = noun === 'command' ? Terminal : noun === 'file' ? FileText : noun === 'search' ? Search : noun === 'message' ? Bot : Wrench;
  return <Disclosure anchor="rail" label={<>
    <VineLeaf index={index} running={running} failed={failed > 0} />
    <Icon size={12} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-3" />
    <span className="min-w-0 flex-1 whitespace-normal break-words">{running ? <Shimmer>{label}</Shimmer> : label}</span>
    {failed > 0 && <span className="shrink-0 text-stale">{failed} failed</span>}
    {running && <span className="sr-only">Working</span>}
  </>}>
    <VineBranch steps={steps} busy={busy} single={steps.length === 1} />
  </Disclosure>;
}

function DispatchLine({ row, index, busy, anchor = 'rail' }: { row: DispatchRow; index: number; busy: boolean; anchor?: 'rail' | 'step' }) {
  const highlight = (on: boolean) => window.dispatchEvent(new CustomEvent('canopy:highlight', { detail: { agentId: on ? row.agentId ?? null : null } }));
  const working = busy && !row.result && row.steps.some(s => s.output === null);
  const label = <>
    <VineLeaf index={index} running={working} failed={row.steps.some(s => s.isError)} />
    <Bot size={12} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-3" />
    <span className="min-w-0 flex-1 break-words" title={`Sent ${row.agentType}: ${row.task}. ${row.reason}`}>{working ? <Shimmer>{`Sent ${row.agentType}: ${row.task}`}</Shimmer> : <>Sent {row.agentType}: {row.task}</>}</span>
    {row.steps.length > 0 && <span className="shrink-0 text-text-3">{row.steps.length} step{row.steps.length === 1 ? '' : 's'}</span>}
  </>;
  if (!row.steps.length && !row.result) return <div data-rail-anchor={anchor === 'rail' || undefined} data-step-anchor={anchor === 'step' || undefined} data-vine-child={anchor === 'step' || undefined} data-dispatch-agent={row.agentId} className="relative flex min-h-9 w-full items-center gap-2 py-1.5"
    onMouseEnter={() => highlight(true)} onMouseLeave={() => highlight(false)}>{label}</div>;
  return <div data-dispatch-agent={row.agentId}>
    <Disclosure anchor={anchor} onHover={highlight} label={label}>
      <VineBranch steps={row.steps} result={row.result} busy={busy} />
    </Disclosure>
  </div>;
}

type ToolRow = Extract<Row, { kind: 'tools' | 'dispatch' }>;

const ToolRun = memo(function ToolRun({ rows, busy, enter }: { rows: ToolRow[]; busy: boolean; enter: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const layout = useVineLayout(container, '[data-rail-anchor]', [rows]);
  const seed = useMemo(() => seedOf(rows[0]?.key ?? ''), [rows]);
  return <Settle enter={enter} className="my-4">
    <div ref={container} className="relative ml-[20px] text-[var(--text-tool)] leading-[1.5] text-text-2">
      {layout && <Vine layout={layout} seed={seed} busy={busy} />}
      {rows.map((row, i) => row.kind === 'tools' ? <ToolSteps key={row.key} steps={row.steps} busy={busy} index={i} /> : <DispatchLine key={row.key} row={row} index={i} busy={busy} />)}
    </div>
  </Settle>;
}, (a, b) => a.busy === b.busy && JSON.stringify(a.rows) === JSON.stringify(b.rows));

const MessageRow = memo(function MessageRow({ id, ts, text, mine, streaming, captureLimited, first, enter, retryText, onQuote, onSend, onOpenTree, link }: {
  id: string; ts?: string; text: string; mine: boolean; streaming?: boolean; captureLimited?: boolean; first: boolean; enter: boolean; retryText?: string; link?: string;
  onQuote?: (text: string) => void; onSend?: (text: string) => void; onOpenTree?: () => void;
}) {
  return <Settle enter={enter} className={`group/reply relative ${mine && !first ? 'mt-10 mb-6' : 'my-6'}`}>
    <div data-message-id={id} data-mine={mine || undefined} title={ts ? new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : undefined} aria-live={mine ? undefined : 'off'} className={mine ? 'ml-auto w-fit max-w-[80%] text-left whitespace-pre-wrap break-words rounded-[var(--radius-m)] border border-white/5 border-t-white/10 bg-raised/65 px-[14px] py-[10px] text-[var(--text-bubble)] leading-[1.6] text-text backdrop-blur-md' : 'min-w-0 w-full text-text'}>
      <span className="sr-only">{mine ? 'You: ' : 'Assistant: '}</span>
      {mine ? text : streaming ? <Grow><Markdown text={text} streaming /></Grow> : <Markdown text={text} />}
      {captureLimited && <p className="mt-2 text-[13px] text-text-2">Saved excerpt. Capture was limited to 2,000 characters.</p>}
    </div>
    {!mine && !streaming && <ChatActions text={text} onQuote={onQuote} link={link}
      onRetry={onSend && retryText !== undefined ? () => onSend(retryText) : undefined} onOpenTree={onOpenTree} />}
  </Settle>;
}, (a, b) => a.id === b.id && a.text === b.text && a.mine === b.mine && a.streaming === b.streaming && a.captureLimited === b.captureLimited
  && a.first === b.first && a.retryText === b.retryText && a.onQuote === b.onQuote && a.link === b.link && a.ts === b.ts
  && a.onSend === b.onSend && a.onOpenTree === b.onOpenTree);

function PermissionCard({ pending, onAnswer }: { pending: PendingPermission; onAnswer: SessionHandle['answer'] }) {
  const [answering, setAnswering] = useState(false);
  const answer = async (allow: boolean) => {
    setAnswering(true);
    try { await onAnswer(allow); } finally { setAnswering(false); }
  };
  return <section aria-label="Permission request" className="mb-3 ml-auto max-w-sm rounded-[var(--radius-s)] border border-border bg-raised p-3 text-[13px]">
    <p className="break-words text-text">{pending.reason || `${pending.toolName} needs your permission.`}</p>
    <details className="mt-1 text-text-2"><summary className="cursor-pointer py-1">{pending.toolName} details</summary>
      <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(pending.input, null, 2)}</pre>
    </details>
    <div className="mt-2 flex justify-end gap-2">
      <Button variant="primary" disabled={answering} onClick={() => void answer(true)}>Allow</Button>
      <Button disabled={answering} onClick={() => void answer(false)}>Deny</Button>
    </div>
  </section>;
}

function Composer({ liveId, cwd, info, handle, active, refresh, text, setText, textarea, mascot }: {
  cwd?: string; mascot: boolean;
  liveId: string | null; info: LiveSessionInfo | null; handle: SessionHandle; active: boolean; refresh: () => void;
  text: string; setText: (text: string) => void; textarea: RefObject<HTMLTextAreaElement | null>;
}) {
  const [model, setModel] = useState(info?.model ?? '');
  const [mode, setMode] = useState<PermissionMode | ''>(info?.mode ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => { setModel(info?.model ?? ''); }, [info?.model]);
  useEffect(() => { setMode(info?.mode ?? ''); }, [info?.mode]);
  useLayoutEffect(() => {
    const el = textarea.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 192)}px`; }
  }, [text]);
  const slash = useSlashPrompts(text, setText, textarea);
  const duck = useDuckColor(info?.cwd ?? cwd, info?.host);
  const reduced = useReducedMotionLive();
  // The duck stays mounted after the turn ends until it has flown off.
  const [duckLive, setDuckLive] = useState(false);
  useEffect(() => { if (handle.busy && mascot) setDuckLive(true); }, [handle.busy, mascot]);
  const mentions = useFileMentions(text, setText, textarea, info?.cwd ?? cwd);
  const submit = () => {
    if (!liveId || !text.trim() || saving) return;
    handle.send(text);
    setText('');
  };
  const actions = useRef({ submit, handle });
  actions.current = { submit, handle };
  useEffect(() => {
    if (!active) return;
    const onCommand = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; action?: string }>).detail;
      const name = (detail?.id ?? detail?.action ?? '').replace(/^session\./, '');
      if (name === 'send') actions.current.submit();
      if (name === 'stop' && actions.current.handle.busy) void actions.current.handle.stop();
      if (name === 'focusComposer') textarea.current?.focus();
    };
    window.addEventListener(COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(COMMAND_EVENT, onCommand);
  }, [active]);
  const choose = async (patch: { model?: string; mode?: PermissionMode }) => {
    if (!liveId || saving) return;
    setSaving(true); setError(''); setSaved(false);
    try {
      await updateSession(liveId, patch);
      refresh();
      if (patch.model) setModel(patch.model);
      if (patch.mode) setMode(patch.mode);
      setSaved(true);
    } catch (e) { setError(`Could not save choice: ${errorText(e)}`); }
    finally { setSaving(false); }
  };
  if (!liveId) return <div className="shrink-0 px-6 pb-4 pt-3">
    <div className="mx-auto flex max-w-[760px] flex-wrap items-center gap-3 border-t border-border pt-3 text-[13px] text-text-2">
      <p className="flex-1">Read only. This chat is running in another app (Claude Code or MonoCode).</p>
      <Button onClick={() => window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: { cwd } }))}>Start a Canopy chat in this folder</Button>
    </div>
  </div>;
  return <div className="shrink-0 px-6 pb-4 pt-3">
    <div className="mx-auto max-w-[760px] text-[14px]">
      {handle.pending && <PermissionCard key={handle.pending.requestId} pending={handle.pending} onAnswer={handle.answer} />}
      {handle.queue.length > 0 && <div aria-label="Queued messages" className="mb-2 text-[13px] text-text-2">
        {handle.queue.map((q, i) => <div key={i} className="flex items-center gap-2 py-1"><span className="min-w-0 flex-1 truncate">Queued: {q}</span><IconButton icon={X} label={`Remove queued message ${i + 1}`} onClick={() => handle.unqueue(i)} /></div>)}
      </div>}
      <div className="cg-glass cg-composer relative rounded-[var(--radius-m)] p-3 transition-[border-color]">
        {slash.menu}{mentions.menu}
        {duckLive && mascot && <ComposerDuck busy={handle.busy} color={duck.color} swatch={duck.swatch} reduced={reduced || document.documentElement.classList.contains('nk-reduce-motion')} onGone={() => setDuckLive(false)} />}
        <textarea ref={textarea} data-composer {...mentions.props} {...mentions.aria} rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-label="Message Canopy" placeholder="Message Canopy. Type / for saved prompts, @ for files" {...slash.aria}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || slash.onKeyDown(e) || mentions.onKeyDown(e)) return;
            // Up in an empty box brings back your last message to edit and send again, like a terminal.
            if (e.key === 'ArrowUp' && !text && !e.altKey && !e.ctrlKey && !e.metaKey) {
              // A queued message is the newest one you wrote; take it back out of the queue to edit it.
              if (handle.queue.length) { e.preventDefault(); setText(handle.queue[handle.queue.length - 1]); handle.unqueue(handle.queue.length - 1); return; }
              const last = [...handle.items].reverse().find((i) => i.kind === 'user');
              if (last?.kind === 'user' && last.text) { e.preventDefault(); setText(last.text); return; }
            } if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
          className="block min-h-12 w-full resize-none border-0 bg-transparent text-[14px] leading-[1.6] text-text placeholder:text-text-2" />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <SessionPickers lockEngine model={model} mode={mode} disabled={saving || !info} onModel={(value) => void choose({ model: value })} onMode={(value) => void choose({ mode: value })} />
          <div className="ml-auto flex items-center gap-2">
            {slash.saveButton}
            {handle.busy && <Button icon={Square} onClick={() => void handle.stop()}>Stop</Button>}
            <Button icon={Send} variant="primary" disabled={!text.trim() || saving} onClick={submit}>Send</Button>
          </div>
        </div>
      </div>
      {slash.dialog}
      {(saving || saved) && <p role="status" className="mt-2 text-xs text-text-2">{saving ? 'Saving choice…' : 'Applies to the next turn.'}</p>}
      {(error || handle.error) && <p role="alert" className="mt-2 text-[13px] text-stale">{error || handle.error}</p>}
    </div>
  </div>;
}

// Header buttons draw their own focus ring so it shows on the glass pill, the Files, Share and Canopy buttons included.
const HEADER_FOCUS = '.aw-chat-head .nk-btn:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: var(--focus-ring-offset); border-radius: var(--radius-s); } .aw-chat-head .nk-btn:focus-visible::before { outline: none; }';

function Header({ title, loading, liveId, chatKey, canopyOpen, onToggleCanopy, onUpdated, exportData, onFiles, extra }: {
  extra?: ReactNode;
  title: string; loading: boolean; liveId: string | null; chatKey?: string; canopyOpen?: boolean; onToggleCanopy?: () => void; onUpdated: () => void;
  exportData: () => { meta: ExportMeta; rows: ExportRow[] }; onFiles?: () => void;
}) {
  const mark = useChatMarks()[chatKey ?? ''] ?? {};
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [savedTitle, setSavedTitle] = useState(title);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setSavedTitle(title); }, [title]);
  const rename = async () => {
    if ((!liveId && !chatKey) || !draft.trim() || saving) return;
    setSaving(true); setError('');
    try {
      if (liveId) { await updateSession(liveId, { title: draft.trim() }); if (chatKey) setMark(chatKey, { title: undefined }); onUpdated(); } else setMark(chatKey!, { title: draft.trim() });
      setSavedTitle(draft.trim()); setEditing(false);
    }
    catch (e) { setError(`Could not rename chat: ${errorText(e)}`); }
    finally { setSaving(false); }
  };
  return <header className="aw-chat-head relative z-20 shrink-0 bg-surface px-6 pb-3 pt-5">
    <style>{HEADER_FOCUS}</style>
    <div className="flex flex-nowrap items-center gap-2 [&>*]:shrink-0">
      {editing ? <form className="!shrink flex min-w-0 flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); void rename(); }}>
        <input aria-label="Chat title" autoFocus value={draft} disabled={saving} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setEditing(false); } }} className="min-w-0 flex-1 rounded border border-border bg-raised px-2 py-1 text-base text-text" />
        <Button type="submit" disabled={saving || !draft.trim()}>Save</Button><Button disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
      </form> : <h1 title={savedTitle} className="!shrink min-w-0 flex-1 basis-0 truncate text-[17px] leading-[24px] font-medium tracking-[-0.01em] text-text">{savedTitle}</h1>}
      {(liveId || chatKey) && !editing && <IconButton icon={Pencil} label="Rename chat" onClick={() => { setDraft(savedTitle); setEditing(true); }} />}
      {chatKey && !editing && <IconButton icon={Star} label={mark.starred ? 'Remove star' : 'Star chat'} active={!!mark.starred} className={mark.starred ? 'aw-starred' : ''} onClick={() => setMark(chatKey, { starred: !mark.starred })} />}
      {chatKey && !editing && <IconButton icon={Pin} label={mark.pinned ? 'Unpin chat' : 'Pin chat to top'} active={!!mark.pinned} onClick={() => setMark(chatKey, { pinned: !mark.pinned })} />}
      {!editing && onFiles && <Button variant="ghost" icon={FileDiff} aria-label="Files changed" title="Files changed" onClick={onFiles}><span className="aw-hdr-label">Files</span></Button>}
      {/* Kept mounted while loading or renaming so palette export commands always have a listener. */}
      <ExportMenu data={exportData} hidden={editing} waiting={loading} />
      {!editing && extra}
      {onToggleCanopy && <Button variant="ghost" icon={Network} className="aw-canopy-opener" aria-expanded={!!canopyOpen} aria-controls="aw-canopy-panel"
        title={canopyOpen ? 'Hide Canopy panel' : 'Show Canopy panel'} onClick={onToggleCanopy}>Canopy</Button>}
    </div>
    {error && <p role="alert" className="mt-2 text-[13px] text-stale">{error}</p>}
  </header>;
}

/** While Find is open, page in earlier history of a live chat so every turn is searchable. */
function LoadAll({ load }: { load: () => Promise<void> }) {
  useEffect(() => { void load(); }, [load]);
  return null;
}

function ChatPane({ session, info, liveId, live, onOpenTree, canopyOpen, onToggleCanopy, active, refresh, mascot }: {
  session: Session | null; info: LiveSessionInfo | null; liveId: string | null; live: boolean; onOpenTree?: () => void; canopyOpen?: boolean; onToggleCanopy?: () => void; active: boolean; refresh: () => void; mascot: boolean;
}) {
  const titles = useTitles();
  const handle = useSession(liveId);
  const history = useSessionHistory(session, live);
  const loading = liveId ? handle.loading : history.loading;
  const rows = useMemo(() => conversationRows(liveId ? handle.items : null, session, history), [liveId, handle.items, session, history]);
  const [visibleCount, setVisibleCount] = useState(60);
  const blocks = useMemo(() => {
    const result: ((Exclude<Row, ToolRow> & { retryText?: string }) | { kind: 'run'; key: string; rows: ToolRow[] })[] = [];
    let retryText: string | undefined;
    for (const row of rows) {
      if (row.kind === 'tools' || row.kind === 'dispatch') {
        const last = result.at(-1);
        if (last?.kind === 'run') last.rows.push(row);
        else result.push({ kind: 'run', key: row.key, rows: [row] });
      } else {
        if (row.kind === 'message' && row.mine) retryText = row.text;
        result.push({ ...row, retryText });
      }
    }
    return result;
  }, [rows]);
  const turnStarts = blocks.flatMap((row, index) => row.kind === 'continuation' || (row.kind === 'message' && row.mine) ? [index] : []);
  const firstVisible = turnStarts.length > visibleCount ? turnStarts[turnStarts.length - visibleCount] : 0;
  // Find searches again when more turns mount, not only when rows change (opening find renders every turn in a transition).
  const findVersion = useMemo(() => [rows, firstVisible], [rows, firstVisible]);
  const visibleBlocks = blocks.slice(firstVisible);
  const enteringMessages = new Set(rows.filter(row => row.kind === 'message').slice(-6).map(row => row.key));
  const scroller = useRef<HTMLDivElement>(null);
  const prepend = useRef<{ height: number; top: number } | null>(null);
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  const draftKey = liveId ? liveKey(liveId) : undefined;
  const [draft, setDraft] = useState(() => loadDraft(draftKey));
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  useEffect(() => { const t = setTimeout(() => saveDraft(draftKey, draft), 300); return () => clearTimeout(t); }, [draft, draftKey]);
  // Leaving the chat writes the newest text at once, so a send or a last keystroke is never lost to the delay.
  useEffect(() => () => saveDraft(draftKey, latestDraft.current), [draftKey]);
  const [filesOpen, setFilesOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const liveIdRef = useRef(liveId);
  liveIdRef.current = liveId;
  const hasEarlierRef = useRef(handle.hasEarlier);
  hasEarlierRef.current = handle.hasEarlier;
  const loadEarlierRef = useRef(handle.loadEarlier);
  loadEarlierRef.current = handle.loadEarlier;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const quote = useCallback((text: string) => {
    const quoted = text.split('\n').map(line => `> ${line}`).join('\n');
    setDraft(previous => `${previous}${previous ? '\n\n' : ''}${quoted}\n\n`);
    textarea.current?.focus();
  }, []);
  const actions = useRef({ send: handle.send, onOpenTree });
  actions.current = { send: handle.send, onOpenTree };
  const send = useCallback((text: string) => actions.current.send(text), []);
  const openTree = useCallback(() => actions.current.onOpenTree?.(), []);
  const busy = liveId ? handle.busy : live && session?.status === 'working';
  const reduced = useReducedMotionLive();
  const [dispatchTarget, setDispatchTarget] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    const showAgent = (event: Event) => {
      const detail = (event as CustomEvent<{ agentId: string; sessionKey?: string }>).detail;
      if (!detail?.agentId || (detail.sessionKey && detail.sessionKey !== session?.key)) return;
      pinned.current = false;
      setVisibleCount(Number.MAX_SAFE_INTEGER);
      setDispatchTarget(detail.agentId);
    };
    window.addEventListener('canopy:show-agent', showAgent);
    return () => window.removeEventListener('canopy:show-agent', showAgent);
  }, [active, session?.key]);
  useLayoutEffect(() => {
    if (!dispatchTarget) return;
    const row = [...(scroller.current?.querySelectorAll<HTMLElement>('[data-dispatch-agent]') ?? [])]
      .find(element => element.dataset.dispatchAgent === dispatchTarget);
    setDispatchTarget(null);
    if (!row) return;
    row.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' });
    row.focus({ preventScroll: true });
  }, [dispatchTarget, visibleCount, rows, reduced]);
  useMessageJump({ sessionKeys: [session?.key, liveId ? liveKey(liveId) : undefined], rows, loading: loading || handle.loadingEarlier, scroller, reduced, hasEarlier: !!liveId && handle.hasEarlier, loadEarlier: handle.loadEarlier, onReveal: () => { pinned.current = false; setVisibleCount(Number.MAX_SAFE_INTEGER); } });
  const visible = usePageVisible();
  const seenKey = session?.key ?? (liveId ? liveKey(liveId) : undefined);
  // Looking at a chat marks it read, again whenever it changes while open.
  // Store the chat's own last-activity time (server clock), not this browser's clock.
  useEffect(() => {
    if (!active || !visible || !seenKey) return;
    markSeen(seenKey, Math.max(Date.parse(session?.last_seen ?? '') || 0, Date.parse(info?.updated ?? '') || 0) || Date.now());
  }, [active, visible, seenKey, session?.last_seen, info?.updated]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && prepend.current) {
      el.scrollTop = prepend.current.top + el.scrollHeight - prepend.current.height;
      prepend.current = null;
    }
  }, [visibleCount, blocks]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const follow = () => { if (pinned.current) el.scrollTop = el.scrollHeight; };
    follow();
    const observer = new ResizeObserver(follow);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);
  const jump = () => { pinned.current = true; scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: reduced ? 'auto' : 'smooth' }); };
  useEffect(() => {
    if (!active) return;
    const onCommand = (event: Event) => {
      const d = (event as CustomEvent<{ id?: string; action?: string }>).detail;
      if (['session.jumpLatest', 'jumpLatest', 'jumpToLatest'].includes(d?.id ?? d?.action ?? '')) jump();
      // Find needs every turn on the page, so it shows the whole conversation while open.
      if (d?.id === 'chat.files') setFilesOpen(true);
      // A custom event gets React's default priority, which renders after the next keydown; flushSync mounts the bar and
      // focuses it now so the first letter typed lands in the box. The full chat renders after, in a transition.
      if (d?.id === 'session.find') { pinned.current = false; flushSync(() => setFindOpen(true)); startTransition(() => setVisibleCount(Number.MAX_SAFE_INTEGER)); }
      if (d?.id === 'session.prevTurn' || d?.id === 'session.nextTurn') {
        pinned.current = false;
        const dir = d.id === 'session.nextTurn' ? 1 : -1;
        // Past the oldest turn on screen, show every turn (and page in older live history), then try again.
        if (!stepTurn(scroller.current, dir) && dir < 0) {
          setVisibleCount(Number.MAX_SAFE_INTEGER);
          if (liveIdRef.current && hasEarlierRef.current) void loadEarlierRef.current();
          requestAnimationFrame(() => requestAnimationFrame(() => stepTurn(scroller.current, dir)));
        }
      }
    };
    window.addEventListener(COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(COMMAND_EVENT, onCommand);
  }, [active, reduced]);

  const results = handle.items.filter((item): item is Extract<ChatItem, { kind: 'result' }> => item.kind === 'result');
  const { tokens, cost, estimated } = chatTotals(session, results);
  const lastTurn = [...handle.items].reverse().find(item => item.kind === 'user');
  const firstUser = handle.items.find(item => item.kind === 'user' && item.text.trim() && !item.text.trimStart().startsWith('<') && !isAutomaticContinuation(item.text));
  const firstAsk = (history.firstAsk && !isAutomaticContinuation(history.firstAsk) ? history.firstAsk : undefined) || (firstUser?.kind === 'user' ? firstUser.text : undefined)
    || session?.trail.find(t => t.kind === 'ask' && !t.agent_id && t.iteration === 1 && !isAutomaticContinuation(t.text))?.text;
  const synopsis = session ? titles[session.key] : undefined;
  const renamed = info?.renamed ? info.title : undefined;
  const title = renamed || synopsis || cleanTitle(firstAsk || info?.title || session?.project || (info?.cwd ? basename(info.cwd) : 'Chat'));
  return <section aria-label="Chat" className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-surface">
    <style>{markdownStyles}</style>
    <Header title={title} loading={loading} liveId={liveId} chatKey={session?.key ?? (liveId ? liveKey(liveId) : undefined)} canopyOpen={canopyOpen} onToggleCanopy={onToggleCanopy} onUpdated={refresh}
      onFiles={session?.session_id ? () => setFilesOpen(true) : undefined}
      exportData={() => ({ rows, meta: { title, host: info?.host ?? session?.host ?? localHost(), cwd: info?.cwd ?? session?.cwd, branch: session?.git_branch, model: info?.model ?? session?.model,
        started: session?.started ?? info?.created, updated: session?.last_seen ?? info?.updated, tokens, cost, estimated, status: busy ? 'working' : session?.status ?? info?.status } })}
      extra={<>{/* board lane */}<ChatVaultButtons session={session} sessionKey={session?.key ?? (liveId ? liveKey(liveId) : '')} title={title} /><ChatBoardButton sessionKey={session?.key ?? (liveId ? liveKey(liveId) : '')} title={title} /></>} />
    <div className="sr-only" aria-live="polite" aria-relevant="additions" aria-label="Assistant messages">
      {rows.filter(row => row.kind === 'message' && !row.mine && !row.streaming).slice(-1).map(row => row.kind === 'message' ? <p key={row.key}>Assistant: {row.text}</p> : null)}
    </div>
    <div className="relative isolate min-h-0 flex-1">
      {findOpen && liveId && handle.hasEarlier && !handle.loadingEarlier && <LoadAll load={handle.loadEarlier} />}
      {findOpen && <FindBar scroller={scroller} version={findVersion} reduced={reduced} onClose={() => { setFindOpen(false); textarea.current?.focus(); }} />}
      <LeafDrift busy={!!busy} active={active} />
    <div ref={scroller} onScroll={() => { const el = scroller.current!; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48; setAway(!pinned.current); }} role="log" aria-busy={loading} aria-live="off" aria-relevant="additions" aria-label="Conversation" className="relative z-10 h-full overflow-y-auto scroll-pb-24 px-6 pb-24">
      <div className="mx-auto max-w-[760px] text-[var(--text-body)] leading-[var(--leading-body)] [font-optical-sizing:auto]">
        {loading && (history.error && !liveId ? <p role="status" className="py-8 text-[13px] text-text-2">History could not load. Retrying…</p>
          : <div role="status" className="flex flex-col gap-2.5 py-6"><span className="sr-only">Loading history…</span>
            <span aria-hidden className="aw-sk aw-boot-bubble" /><span aria-hidden className="aw-sk" style={{ width: '92%' }} /><span aria-hidden className="aw-sk" style={{ width: '84%' }} /><span aria-hidden className="aw-sk" style={{ width: '60%' }} /></div>)}
        {!loading && !rows.length && <p className="py-8 text-[13px] text-text-2">No messages yet.</p>}
        {!loading && (firstVisible > 0 || handle.hasEarlier) && <Button disabled={handle.loadingEarlier} className="my-4" onClick={() => {
          const el = scroller.current;
          if (el) prepend.current = { height: el.scrollHeight, top: el.scrollTop };
          pinned.current = false;
          setVisibleCount(count => count + 60);
          if (firstVisible === 0) void handle.loadEarlier();
        }}>{handle.loadingEarlier ? 'Loading earlier history…' : 'Load earlier'}</Button>}
        {!loading && firstVisible === 0 && !handle.hasEarlier && rows.length > 0 && <p className="py-4 text-[12px] text-text-3">Start of saved history</p>}
        {!loading && visibleBlocks.map((row, index) => {
          if (row.kind === 'run') return <ToolRun key={row.key} rows={row.rows} busy={!!busy && row.rows.some(r => r.kind === 'tools' && r.steps.some(step => step.output === null))} enter={index >= visibleBlocks.length - 6} />;
          if (row.kind === 'error') return <p key={row.key} role="alert" className="my-3 text-[13px] text-stale">{row.text}</p>;
          if (row.kind === 'continuation') return <p key={row.key} className="my-3 text-center text-[12px] text-text-3">Continued automatically</p>;
          return <MessageRow key={row.key} id={row.key} ts={row.ts} text={row.text} mine={row.mine} streaming={row.streaming} captureLimited={row.captureLimited} first={row.key === rows[0]?.key}
            enter={enteringMessages.has(row.key)} retryText={row.retryText} link={seenKey && row.ts ? messageLink(seenKey, row.ts) : undefined} onQuote={liveId ? quote : undefined} onSend={liveId ? send : undefined} onOpenTree={onOpenTree ? openTree : undefined} />;
        })}
        {busy && <div role="status" className="relative my-3 ml-[20px] flex min-h-9 items-center gap-2 py-2 text-[var(--text-meta)] text-text-2">
          {handle.pending ? <><VineLeaf index={0} />Waiting on you</> : <><Shimmer>Working</Shimmer><WorkingLeaves /></>}
        </div>}
      </div>
    </div>
    </div>
    <FilesPanel open={filesOpen} onClose={() => setFilesOpen(false)} host={session?.host ?? info?.host ?? localHost()} sessionId={session?.session_id} title={title} />
    <div className="relative shrink-0">
      {away && (
        <button type="button" onClick={jump} className="glass absolute bottom-full left-1/2 z-10 mb-2 inline-flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full px-3 text-[13px] text-text-2 hover:text-text">
          <ArrowDown size={14} aria-hidden />Latest
        </button>
      )}
      <Composer liveId={liveId} cwd={info?.cwd ?? session?.cwd ?? undefined} info={info} handle={handle} active={active} refresh={refresh} text={draft} setText={setDraft} textarea={textarea} mascot={mascot} />
    </div>
  </section>;
}

export function Chat({ session, state, live, onOpenTree, canopyOpen, onToggleCanopy, sessionKey, active = true, mascot = false }: {
  session: Session | null; state: State; live: boolean; onOpenTree?: () => void; canopyOpen?: boolean; onToggleCanopy?: () => void; onSplit?: () => void; sessionKey?: string; active?: boolean; mascot?: boolean;
}) {
  const { sessions, refresh } = useLiveSessions();
  const selected = session ? state.sessions[session.key] ?? session : null;
  const match = sessions.find((s) => s.claudeSessionId === selected?.session_id && s.host === selected?.host);
  const liveId = liveIdFromKey(sessionKey) ?? match?.id ?? null;
  const info = sessions.find((s) => s.id === liveId) ?? null;
  const current = selected ?? (info?.claudeSessionId ? Object.values(state.sessions).find((s) => s.session_id === info.claudeSessionId) ?? null : null);
  if (!liveId && !current) return <div className="flex h-full items-center justify-center text-sm text-text-2">Choose a chat from the sidebar.</div>;
  return <ChatPane key={liveId ?? current?.key} session={current} info={info} liveId={liveId} live={live} onOpenTree={onOpenTree} canopyOpen={canopyOpen} onToggleCanopy={onToggleCanopy} active={active} refresh={refresh} mascot={mascot} />;
}
