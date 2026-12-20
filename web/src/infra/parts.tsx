import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { motion } from 'motion/react';
import { Button, Panel } from '../ui';
import { breathe, leafIn, useReducedMotionLive } from '../ui/motion';
import { postAction, quickAction, startFixChat } from './actions';
import { isSnoozed, overdue, sinceText } from './model';
import { exact, rel, RUN_CELLS, runCells, statusOf, STATUS_LABEL, type Card, type SourceNote, type WmDay, workMemoryNote } from './types';

export function Dot({ status }: { status: string }) {
  const s = statusOf(status);
  const reduced = useReducedMotionLive();
  return <motion.span className={`ifr-dot is-${s}`} aria-hidden {...(s === 'running' && !reduced ? breathe : {})} />;
}

/** Row and card props: leaf in and out, siblings slide on layout change. Reduced motion keeps the fade only. */
export function useLeaf() {
  const reduced = useReducedMotionLive();
  return reduced
    ? { variants: { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } }, initial: 'hidden', animate: 'shown', exit: 'exit' }
    : { variants: leafIn, initial: 'hidden', animate: 'shown', exit: 'exit', layout: 'position' as const };
}

/** True for one beat after the status changes, never on first render. */
export function useStatusFlash(status: string) {
  const prev = useRef(status);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (prev.current === status) return;
    prev.current = status;
    setOn(true);
    const t = setTimeout(() => setOn(false), 600);
    return () => clearTimeout(t);
  }, [status]);
  return on;
}

/** Edge and tint class: failed is red, late is amber. */
export const cueClass = (c: Card) => (c.red || statusOf(c.status) === 'failed' ? ' cue-failed' : statusOf(c.status) === 'late' ? ' cue-late' : '');

const at = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: ms % 3600000 ? '2-digit' : undefined });

export function Chips({ card }: { card: Card }) {
  const snoozed = isSnoozed(card);
  if (!snoozed && !card.paused) return null;
  return <>{snoozed && <span className="ifr-chip">Snoozed until {at(card.snoozedUntil as number)}</span>}{card.paused && <span className="ifr-chip">Paused</span>}</>;
}

/** Thin bar under a row: green up to one cadence late, amber past 1, red past 2. Running shows a sheen. */
export function OverdueBar({ card, now }: { card: Card; now: number }) {
  const r = overdue(card, now);
  const running = statusOf(card.status) === 'running';
  if (r == null && !running) return null;
  return (
    <span className={`ifr-od${running ? ' is-running' : ''}`} aria-hidden>
      {r != null && <span className={`ifr-od-fill ${r > 2 ? 'is-red' : r > 1 ? 'is-amber' : 'is-green'}`} style={{ width: `${Math.round(Math.min(r, 3) / 3 * 100)}%` }} />}
    </span>
  );
}

/** One small button on a collapsed row or card. Run now asks first; clicks never select or expand the card. */
export function QuickAction({ card }: { card: Card }) {
  const a = quickAction(card);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!a) return null;
  const stop = (e: SyntheticEvent) => e.stopPropagation();
  const go = async () => {
    setAsk(false); setBusy(true); setErr('');
    const r = await postAction(card.id, 'run');
    setBusy(false);
    if (!r.ok) setErr(r.error ?? 'Run failed');
  };
  return (
    <span role="group" aria-label={`${card.name} quick action`} className={`ifr-qa${ask ? ' is-confirm' : ''}`} onClick={stop} onKeyDown={stop}>
      {err && <span className="ifr-meta" role="status">{err}</span>}
      {ask ? (
        <>
          <span className="ifr-meta">Run {card.name}?</span>
          <Button variant="primary" onClick={go}>Run</Button>
          <Button onClick={() => setAsk(false)}>Cancel</Button>
        </>
      ) : (
        <Button disabled={busy} onClick={() => (a.key === 'fix' ? startFixChat(card, null) : setAsk(true))}>{a.label}</Button>
      )}
    </span>
  );
}

/** The newest 14 runs as cells, oldest at the left; until there are 14, a count says how many so far. */
export function Strip({ card }: { card: Card }) {
  const cells = runCells(card);
  const n = cells.length;
  return (
    <span className="ifr-strip" role="img" aria-label={`${n} recent runs, newest at the right`}>
      {cells.map((r, i) => <span key={i} className={`ifr-cell is-${statusOf(r.status)}`} title={`${exact(r.at)}: ${STATUS_LABEL[statusOf(r.status)]}${r.note ? `, ${r.note}` : ''}`} />)}
      {n < RUN_CELLS && <span className="ifr-meta">{n === 0 ? 'No runs yet' : `${n} ${n === 1 ? 'run' : 'runs'} so far`}</span>}
    </span>
  );
}

export const lastRunText = (c: Card, now: number) => {
  const since = sinceText(c, now);
  if (since) return since;
  const s = statusOf(c.status);
  const when = rel(c.lastRunAt, now);
  return s === 'failed' || s === 'late' || s === 'running' || s === 'not-connected' ? `${STATUS_LABEL[s]}${c.lastRunAt ? ` · ${when}` : ''}` : when;
};

const dayLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** Last 30 days of Work Memory as one bar per day. */
export function WorkMemory({ days, sources, day, onDay }: { days: WmDay[]; sources: SourceNote[]; day: string | null; onDay: (d: string | null) => void }) {
  const note = workMemoryNote(sources);
  const max = Math.max(1, ...days.map((d) => d.total));
  const total = days.reduce((s, d) => s + d.total, 0);
  const commits = days.reduce((s, d) => s + d.commits, 0);
  return (
    <Panel glass title="Work Memory" className="ifr-wm" actions={days.length ? <span className="ifr-meta">{total.toLocaleString('en-US')} receipts, {commits.toLocaleString('en-US')} commits, last {days.length} days</span> : undefined}>
      {days.length ? (
        <>
        <div className="ifr-bars" role="group" aria-label={`Work Memory receipts per day, last ${days.length} days`}>
          {days.map((d) => (
            <button key={d.date} type="button" className={`ifr-bar${d.date === day ? ' is-on' : ''}`} aria-pressed={d.date === day} aria-label={`${d.date}: ${d.total} receipts, ${d.commits} commits`} title={`${d.date}: ${d.total} receipts, ${d.commits} commits, ${d.sessions} sessions`} onClick={() => onDay(d.date === day ? null : d.date)}>
              <span className="ifr-bar-fill" style={{ height: `${Math.max(4, Math.round((d.total / max) * 100))}%` }} />
            </button>
          ))}
        </div>
        <div className="ifr-axis ifr-meta" aria-hidden><span>{dayLabel(days[0].date)}</span><span>{dayLabel(days[Math.floor(days.length / 2)].date)}</span><span>{dayLabel(days[days.length - 1].date)}</span></div>
        </>
      ) : <p className="ifr-quiet">{note?.note ?? 'No Work Memory days read. Set your vault folder in Settings > Vault.'}</p>}
    </Panel>
  );
}
