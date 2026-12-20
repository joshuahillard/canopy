import { memo, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Bot, CheckCircle, ChevronRight, FileText, Search, Terminal, Wrench } from 'lucide-react';
import { AnimatePresence, motion, type Variants } from 'motion/react';
import { Shimmer } from './ui/Shimmer';
import { AgentSynopsis } from './canopy/AgentSynopsis';
import { leafEase, useReducedMotionLive } from './ui/motion';
import { usePageVisible } from './LeafDrift';
import { dispatchWorking } from './liveRun';
import { Button } from './ui';
import type { ToolPermission } from './useSession';
import { receiptOf, stepLabel, type DispatchRow, type Step, type ToolRow } from './chatRows';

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

// The Worked line and dispatch rows remount when a run moves under the newest reply, so their open state is kept by key.
const openKeys = new Set<string>();

function Disclosure({ label, children, onHover, openKey }: { label: ReactNode; children: ReactNode; onHover?: (on: boolean) => void; openKey?: string }) {
  const [open, setOpenState] = useState(() => !!openKey && openKeys.has(openKey));
  const setOpen = (v: boolean) => { if (openKey) { if (v) openKeys.add(openKey); else openKeys.delete(openKey); } setOpenState(v); };
  const reduced = useReducedMotionLive();
  const id = useId();
  const chevron = <ChevronRight size={16} aria-hidden />;
  return <div>
    <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
      onMouseEnter={onHover && (() => onHover(true))} onMouseLeave={onHover && (() => onHover(false))} onFocus={onHover && (() => onHover(true))} onBlur={onHover && (() => onHover(false))}
      className="flex min-h-8 w-full items-center gap-2 rounded-[var(--radius-s)] py-1 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text">
      {reduced ? <span className="inline-flex shrink-0" style={{ transform: `rotate(${open ? 90 : 0}deg)` }}>{chevron}</span>
        : <motion.span className="inline-flex shrink-0" animate={{ rotate: open ? 90 : 0 }} transition={{ duration: 0.28, ease: leafEase }}>{chevron}</motion.span>}
      {label}
    </button>
    <AnimatePresence initial={false}>
      {open && <motion.div id={id} initial={reduced ? false : { height: 0, opacity: 0, overflow: 'hidden' }} animate={{ height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }}
        exit={{ height: 0, opacity: 0, overflow: 'hidden' }} transition={{ duration: reduced ? 0 : 0.28, ease: leafEase }}>
        {children}
      </motion.div>}
    </AnimatePresence>
  </div>;
}

const MONO = '[font-family:"JetBrains_Mono",ui-monospace,monospace]';
const iconOf = (noun: string) => noun === 'command' ? Terminal : noun === 'file' ? FileText : noun === 'search' ? Search : noun === 'message' ? Bot : Wrench;

function Output({ text, failed }: { text: string; failed?: boolean }) {
  return <pre data-step-output className={`ml-6 max-h-80 overflow-auto whitespace-pre-wrap break-words py-1.5 text-[length:var(--fs-meta)] leading-[1.55] [overflow-anchor:none] ${MONO} ${failed ? 'text-stale' : 'text-text'}`}>{text}</pre>;
}

function StepRow({ step, busy }: { step: Step; busy: boolean }) {
  const running = busy && step.output === null;
  const { label, noun } = stepLabel(step, running);
  const Icon = iconOf(noun);
  return <Disclosure label={<>
    <Icon size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
    <span className="min-w-0 flex-1 break-words">{running ? <Shimmer>{label}</Shimmer> : label}{step.isError ? ' · Failed' : ''}</span>
  </>}>
    <Output text={step.output === null ? 'Waiting for output.' : step.output || 'No output.'} failed={step.isError} />
  </Disclosure>;
}

function DispatchRow({ row, busy, live }: { row: DispatchRow; busy: boolean; live?: boolean }) {
  const highlight = (on: boolean) => window.dispatchEvent(new CustomEvent('canopy:highlight', { detail: { agentId: on ? row.agentId ?? null : null } }));
  const working = dispatchWorking(row, busy, live);
  const text = `${working ? 'Sending' : 'Sent'} ${row.agentType}: ${row.task}`;
  const label = <>
    <Bot size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
    <span className="min-w-0 flex-1 break-words" title={row.reason}>{working ? <Shimmer>{text}</Shimmer> : text}</span>
  </>;
  if (!row.result) return <div data-dispatch-agent={row.agentId} data-working={working || undefined} className="flex min-h-8 items-center gap-2 py-1" onMouseEnter={() => highlight(true)} onMouseLeave={() => highlight(false)}>{label}</div>;
  return <div data-dispatch-agent={row.agentId} data-working={working || undefined}>
    <Disclosure onHover={highlight} label={label} openKey={row.agentId}>
      <Output text={row.result} />
      {row.agentId && <AgentSynopsis agentId={row.agentId} report={row.result} />}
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

const Outcome = ({ permission, label }: { permission: ToolPermission; label: string }) => <p data-permission={permission.state} className="py-1 text-[length:var(--fs-body)] text-text">
  {permission.state === 'allowed' ? 'Allowed' : permission.state === 'denied' ? 'Denied' : 'No answer'}: {label}
</p>;

function PermissionCard({ permission, label, onAnswer }: { permission: ToolPermission; label: string; onAnswer: Answer }) {
  const [answering, setAnswering] = useState(false);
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

/** The agent is waiting on an answer: full width above the composer, never inside the Worked line. */
export function PendingAsks({ rows, onAnswer }: { rows: ToolRow[]; onAnswer: Answer }) {
  return <>{rows.flatMap(permissionsOf).filter(({ permission }) => permission.state === 'pending').map(({ permission, label }) => permission.toolName === 'AskUserQuestion'
    ? <QuestionCard key={permission.requestId} permission={permission} onAnswer={onAnswer} />
    : <PermissionCard key={permission.requestId} permission={permission} label={label} onAnswer={onAnswer} />)}</>;
}

const Receipt = ({ step }: { step: Step }) => {
  const { workflow, phase, time } = receiptOf(step)!;
  return <p data-receipt className={`flex min-h-8 items-center gap-2 py-1 ${phase === 'blocked' ? 'text-stale' : 'text-text'}`}>
    <CheckCircle size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
    <span className="min-w-0 break-words">{['Recorded ' + workflow, phase, time].filter(Boolean).join(' · ')}</span>
  </p>;
};

export const ToolRun = memo(function ToolRun({ rows, live, busy, enter }: { rows: ToolRow[]; live?: boolean; busy: boolean; enter: boolean }) {
  const all = rows.flatMap(row => row.kind === 'tools' ? row.steps : []);
  const receipts = all.filter(step => receiptOf(step));
  const steps = all.filter(step => !receiptOf(step));
  const dispatches = rows.filter((row): row is DispatchRow => row.kind === 'dispatch');
  const count = steps.length + dispatches.length;
  const running = steps.some(step => busy && step.output === null) || dispatches.some(row => dispatchWorking(row, busy, live));
  const failed = steps.filter(step => step.isError).length;
  const meta = [`${count} step${count === 1 ? '' : 's'}`, dispatches.length ? `${dispatches.length} agent${dispatches.length === 1 ? '' : 's'}` : ''].filter(Boolean);
  const head = `${running ? 'Working' : 'Worked'} · ${meta.join(' · ')}`;
  const outcomes = rows.flatMap(permissionsOf).filter(({ permission }) => permission.state !== 'pending');
  return <Settle enter={enter} className="my-4 text-[length:var(--fs-meta)] leading-[1.5] text-text">
    {count > 0 && <Disclosure openKey={`worked:${rows[0]?.key}`} label={<>
      <span className="min-w-0 break-words">{running ? <Shimmer>{head}</Shimmer> : head}{failed > 0 && <span className="text-stale"> · {failed} failed</span>}</span>
    </>}>
        {rows.map(row => row.kind === 'dispatch' ? <DispatchRow key={row.key} row={row} busy={busy} live={live} /> : row.steps.filter(step => !receiptOf(step)).map((step, i) => <StepRow key={`${row.key}:${i}`} step={step} busy={busy} />))}
        {outcomes.map(({ permission, label }) => <Outcome key={permission.requestId} permission={permission} label={label} />)}
    </Disclosure>}
    {receipts.map((step, i) => <Receipt key={i} step={step} />)}
  </Settle>;
}, (a, b) => a.busy === b.busy && a.live === b.live && JSON.stringify(a.rows) === JSON.stringify(b.rows));
