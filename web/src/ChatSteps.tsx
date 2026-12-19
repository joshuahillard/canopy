import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Bot, ChevronRight, FileText, Search, Terminal, Wrench } from 'lucide-react';
import { AnimatePresence, motion, type Variants } from 'motion/react';
import { Shimmer } from './ui/Shimmer';
import { Markdown } from './markdown';
import { AgentSynopsis } from './canopy/AgentSynopsis';
import { leafEase, useReducedMotionLive } from './ui/motion';
import { Vine, VineLeaf, seedOf, useVineLayout } from './canopy/Vine';
import { usePageVisible } from './LeafDrift';
import { dispatchWorking } from './liveRun';
import { Button } from './ui';
import type { ToolPermission } from './useSession';
import { groupLabel, stepLabel, type DispatchRow, type Step, type ToolRow } from './chatRows';

// Turns rise into place with a small lift and a calm fade.
const rise: Variants = {
  hidden: { opacity: 0, y: 6 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.45, ease: leafEase } },
};

export function Settle({ children, className, enter = true }: { children: ReactNode; className?: string; enter?: boolean }) {
  const reduced = useReducedMotionLive();
  return <motion.div variants={rise} initial={reduced || !enter ? false : 'hidden'} animate={reduced ? { opacity: 1, y: 0, transition: { duration: 0 } } : 'shown'} className={className}>{children}</motion.div>;
}

// Keep measuring after streaming ends so the final code block can finish settling.
export function Grow({ children }: { children: ReactNode }) {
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
export function WorkingLeaves() {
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

// Dispatch rails remount when a running rail moves under the newest reply, so their open state is kept by agent id, which is unique across chats.
const openRails = new Set<string>();

function Disclosure({ label, children, className, anchor, onHover, openKey }: { label: ReactNode; children: ReactNode; className?: string; anchor?: 'rail' | 'step'; onHover?: (on: boolean) => void; openKey?: string }) {
  const [open, setOpenState] = useState(() => !!openKey && openRails.has(openKey));
  const setOpen = (v: boolean) => { if (openKey) { if (v) openRails.add(openKey); else openRails.delete(openKey); } setOpenState(v); };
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
  return <div ref={container} data-vine-branch className="relative pb-2 text-[length:var(--text-meta)] text-text-2" style={{ marginLeft: BRANCH }}>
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

function VineBranch({ steps, result, busy, single, keyBase }: { steps: Step[]; result?: string; busy: boolean; single?: boolean; keyBase?: string }) {
  const seed = useMemo(() => seedOf(JSON.stringify(steps[0]?.input ?? result ?? '')), [steps, result]);
  const running = busy && steps.some(s => s.output === null);
  if (single) return <Branch seed={seed} busy={running} deps={[steps]}><Output step={steps[0]} index={1} /></Branch>;
  return <Branch seed={seed} busy={running} deps={[steps, result]}>
    {steps.map((step, i) => step.nested ? <DispatchLine key={i} row={step.nested} index={i + 1} busy={busy} anchor="step" /> : <Disclosure key={i} anchor="step" openKey={keyBase && `${keyBase}:${i}`} className={stepLabel(step).noun === 'command' ? '[font-family:ui-monospace,monospace]' : undefined}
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

function DispatchLine({ row, index, busy, live, anchor = 'rail' }: { row: DispatchRow; index: number; busy: boolean; live?: boolean; anchor?: 'rail' | 'step' }) {
  const highlight = (on: boolean) => window.dispatchEvent(new CustomEvent('canopy:highlight', { detail: { agentId: on ? row.agentId ?? null : null } }));
  const working = dispatchWorking(row, busy, live);
  const label = <>
    <VineLeaf index={index} running={working} failed={row.steps.some(s => s.isError)} />
    <Bot size={12} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-3" />
    <span className="min-w-0 flex-1 break-words" title={`Sent ${row.agentType}: ${row.task}. ${row.reason}`}>{working ? <Shimmer>{`Sent ${row.agentType}: ${row.task}`}</Shimmer> : <>Sent {row.agentType}: {row.task}</>}</span>
    {row.steps.length > 0 && <span className="shrink-0 text-text-3">{row.steps.length} step{row.steps.length === 1 ? '' : 's'}</span>}
  </>;
  if (!row.steps.length && !row.result) return <div data-rail-anchor={anchor === 'rail' || undefined} data-step-anchor={anchor === 'step' || undefined} data-vine-child={anchor === 'step' || undefined} data-dispatch-agent={row.agentId} data-working={working || undefined} className="relative flex min-h-9 w-full items-center gap-2 py-1.5"
    onMouseEnter={() => highlight(true)} onMouseLeave={() => highlight(false)}>{label}</div>;
  return <div data-dispatch-agent={row.agentId} data-working={working || undefined}>
    <Disclosure anchor={anchor} onHover={highlight} label={label} openKey={row.agentId}>
      <VineBranch steps={row.steps} result={row.result} busy={busy} keyBase={row.agentId} />
      {row.result && row.agentId && <AgentSynopsis agentId={row.agentId} report={row.result} />}
    </Disclosure>
  </div>;
}

type Answer = (allow: boolean, message?: string, requestId?: string, input?: unknown) => Promise<void>;

type Question = { question: string; header?: string; options: { label: string; description?: string }[]; multiSelect?: boolean };
const questionsOf = (input: unknown): Question[] => {
  const qs = (input as { questions?: unknown } | null)?.questions;
  return Array.isArray(qs) ? qs.filter((q): q is Question => !!q && typeof q.question === 'string' && Array.isArray(q.options)) : [];
};

/** The agent asked a question with options: each is a button, more than one when the question allows it, plus a line for another answer. */
function QuestionCard({ permission, onAnswer }: { permission: ToolPermission; onAnswer: Answer }) {
  const questions = questionsOf(permission.input);
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const [answering, setAnswering] = useState(false);
  const answerOf = (q: Question) => [...(picked[q.question] ?? []), ...(other[q.question]?.trim() ? [other[q.question].trim()] : [])];
  const toggle = (q: Question, label: string) => setPicked((p) => {
    const cur = p[q.question] ?? [];
    return { ...p, [q.question]: q.multiSelect ? (cur.includes(label) ? cur.filter((l) => l !== label) : [...cur, label]) : [label] };
  });
  const submit = async () => {
    setAnswering(true);
    try {
      const answers = Object.fromEntries(questions.map((q) => [q.question, answerOf(q).join(', ')]));
      await onAnswer(true, undefined, permission.requestId, { ...(permission.input as Record<string, unknown>), answers });
    } finally { setAnswering(false); }
  };
  return <section aria-label="Question from the agent" className="cg-glass my-2 w-full rounded-[var(--r-card)] p-[var(--space-r-3)] text-[length:var(--fs-body)] text-text">
    {questions.map((q) => <div key={q.question} className="mb-3 last:mb-0">
      {q.header && <p className="text-[length:var(--fs-quiet)] uppercase tracking-wide text-text-3">{q.header}</p>}
      <p className="break-words font-medium">{q.question}</p>
      <div role={q.multiSelect ? 'group' : 'radiogroup'} aria-label={q.question} className="mt-2 flex flex-col gap-1.5">
        {q.options.map((o) => {
          const on = (picked[q.question] ?? []).includes(o.label);
          return <button key={o.label} type="button" role={q.multiSelect ? 'checkbox' : 'radio'} aria-checked={on} onClick={() => toggle(q, o.label)}
            className={`rounded-[var(--radius-s)] border px-3 py-2 text-left transition-colors hover:bg-hover ${on ? 'border-accent-text bg-hover' : 'border-border'}`}>
            <span className="block">{o.label}</span>
            {o.description && <span className="block text-[length:var(--fs-meta)] text-text-2">{o.description}</span>}
          </button>;
        })}
        <input className="st-input" aria-label="Another answer" placeholder="Something else" value={other[q.question] ?? ''} onChange={(e) => setOther((s) => ({ ...s, [q.question]: e.target.value }))} />
      </div>
    </div>)}
    <div className="mt-2 flex justify-end gap-2">
      <Button variant="primary" disabled={answering || !questions.every((q) => answerOf(q).length)} onClick={() => void submit()}>Answer</Button>
      <Button disabled={answering} onClick={() => void onAnswer(false, 'The user skipped the question.', permission.requestId)}>Skip</Button>
    </div>
  </section>;
}

function PermissionCard({ permission, label, onAnswer }: { permission: ToolPermission; label: string; onAnswer: Answer }) {
  const [answering, setAnswering] = useState(false);
  if (permission.state !== 'pending') return <p data-permission={permission.state} className="py-1 text-[length:var(--fs-body)] text-text-2">
    {permission.state === 'allowed' ? 'Allowed' : permission.state === 'denied' ? 'Denied' : 'No answer'}: {label}
  </p>;
  const answer = async (allow: boolean) => {
    setAnswering(true);
    try { await onAnswer(allow, undefined, permission.requestId); } finally { setAnswering(false); }
  };
  const input = (permission.input ?? {}) as Record<string, unknown>;
  const pick = ['command', 'file_path', 'path', 'pattern', 'url', 'description'].map(k => input[k]).find((v): v is string => typeof v === 'string' && !!v.trim());
  const preview = pick ?? (permission.input && Object.keys(input).length ? JSON.stringify(permission.input) : '');
  return <section aria-label="Permission request" className="cg-glass my-2 w-full rounded-[var(--r-card)] p-[var(--space-r-3)] text-[length:var(--fs-body)] text-text">
    <p className="break-words font-medium">{permission.reason || `${permission.toolName} needs your permission.`}</p>
    {preview && <pre data-permission-preview className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words text-[length:var(--fs-meta)] text-text [font-family:ui-monospace,monospace]">{preview}</pre>}
    <div className="mt-2 flex justify-end gap-2">
      <Button variant="primary" disabled={answering} onClick={() => void answer(true)}>Allow</Button>
      <Button disabled={answering} onClick={() => void answer(false)}>Deny</Button>
    </div>
  </section>;
}

const permissionsOf = (row: ToolRow) => [
  ...(row.kind === 'dispatch' && row.permission ? [{ permission: row.permission, label: `Sent ${row.agentType}` }] : []),
  ...row.steps.flatMap(step => step.permission ? [{ permission: step.permission, label: stepLabel(step).label }] : []),
];

export const ToolRun = memo(function ToolRun({ rows, numbers, live, busy, enter, onAnswer }: { rows: ToolRow[]; numbers?: number[]; live?: boolean; busy: boolean; enter: boolean; onAnswer: Answer }) {
  const answerRef = useRef(onAnswer);
  answerRef.current = onAnswer;
  const answer = useCallback<Answer>((...args) => answerRef.current(...args), []);
  const container = useRef<HTMLDivElement>(null);
  const layout = useVineLayout(container, '[data-rail-anchor]', [rows]);
  const seed = useMemo(() => seedOf(rows[0]?.key ?? ''), [rows]);
  return <Settle enter={enter} className="my-4">
    <div ref={container} className="relative ml-[20px] text-[length:var(--text-tool)] leading-[1.5] text-text">
      {layout && <Vine layout={layout} seed={seed} busy={busy} />}
      {rows.map((row, i) => row.kind === 'tools' ? <ToolSteps key={row.key} steps={row.steps} busy={busy} index={numbers?.[i] ?? i} /> : <DispatchLine key={row.key} row={row} index={numbers?.[i] ?? i} busy={busy} live={live} />)}
      {rows.flatMap(permissionsOf).map(({ permission, label }) => permission.toolName === 'AskUserQuestion' && permission.state === 'pending'
        ? <QuestionCard key={permission.requestId} permission={permission} onAnswer={answer} />
        : <PermissionCard key={permission.requestId} permission={permission} label={label} onAnswer={answer} />)}
    </div>
  </Settle>;
}, (a, b) => a.busy === b.busy && a.live === b.live && JSON.stringify(a.rows) === JSON.stringify(b.rows) && JSON.stringify(a.numbers) === JSON.stringify(b.numbers));
