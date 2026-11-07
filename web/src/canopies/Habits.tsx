import { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, Pause, Play, Plus, Trash2, Zap } from 'lucide-react';
import { Button, GlassOverlay, IconButton, Segmented } from '../ui';
import { Markdown } from '../markdown';
import { Row } from '../settings/ui';
import { DAYS, DEFAULT_GRACE_MINUTES, automationScheduleLabel, newTrigger, type Run, type ScheduleKind } from '../automations/model';
import { createHabit, habitRuns, nextLabel, removeHabit, runHabit, setHabitEnabled, setHabitPrompt, whenLabel, type CanopyDetail, type Habit } from './api';

// On screen a habit is called a season; the code keeps the old name.
const pad = (n: number) => String(n).padStart(2, '0');

type Outcome = { label: string; tone: 'posted' | 'quiet' | 'failed' | 'running' | 'waiting' };
export function outcomeOf(r: Run): Outcome {
  if (r.status === 'failed') return { label: 'Couldn’t finish', tone: 'failed' };
  if (r.needsInput || r.status === 'waiting') return { label: 'Needs you', tone: 'waiting' };
  if (r.status === 'running' || r.status === 'pending') return { label: 'Running', tone: 'running' };
  return r.posted ? { label: 'Messaged you', tone: 'posted' } : { label: 'Nothing to report', tone: 'quiet' };
}
/** The one line a card shows for the last run. */
export const resultLine = (r: Run | null): string => !r ? 'No runs yet' : r.status === 'failed' ? `Failed${r.error ? `: ${r.error}` : ''}` : r.summary?.split('\n').find((l) => l.trim()) || outcomeOf(r).label;
const sameDay = (iso: string | null | undefined, now: number) => !!iso && new Date(iso).toDateString() === new Date(now).toDateString();

const Dot = ({ tone }: { tone: Outcome['tone'] | 'paused' }) => <span className={`cn-odot is-${tone}`} aria-hidden="true" />;

/** Today: what is coming up, what already ran, and what is paused. */
export function HabitsToday({ habits, onOpen, onNew, now = Date.now() }: { habits: Habit[]; onOpen: (id: string) => void; onNew: () => void; now?: number }) {
  if (habits.length === 0) {
    return (
      <div className="cn-empty">
        <Zap size={24} aria-hidden="true" />
        <h3 className="cn-title">No seasons yet</h3>
        <p className="cn-meta">A season is something this Canopy does on a schedule, like a morning check, and only tells you when it matters.</p>
        <Button variant="primary" icon={Plus} onClick={onNew}>New season</Button>
      </div>
    );
  }
  const upcoming = habits.filter((h) => h.enabled && h.nextDue).sort((a, b) => String(a.nextDue).localeCompare(String(b.nextDue)));
  const done = habits.filter((h) => sameDay(h.lastRun?.startedAt, now)).sort((a, b) => String(b.lastRun?.startedAt).localeCompare(String(a.lastRun?.startedAt)));
  const paused = habits.filter((h) => !h.enabled);
  const card = (h: Habit, when: string, tone: Outcome['tone'] | 'paused', status: string) => (
    <button key={`${h.id}-${status}`} type="button" className="cn-habit" onClick={() => onOpen(h.id)}>
      <span className="cn-item-top"><span className="cn-row-title truncate">{h.name}</span><span className="cn-meta">{when}</span></span>
      <span className="cn-meta cn-clamp">{resultLine(h.lastRun)}</span>
      <span className="cn-habit-status"><Dot tone={tone} /><span className="cn-meta">{status}</span></span>
    </button>
  );
  return (
    <>
      <div className="cn-pane-head"><h3 className="cn-title grow">Today</h3><Button icon={Plus} onClick={onNew}>New season</Button></div>
      <section className="cn-block"><h4 className="cn-label">Upcoming</h4>
        {upcoming.length === 0 && <p className="cn-meta">Nothing scheduled.</p>}
        {upcoming.map((h) => card(h, nextLabel(h.nextDue) ?? '', 'quiet', automationScheduleLabel(h)))}
      </section>
      <section className="cn-block"><h4 className="cn-label">Done</h4>
        {done.length === 0 && <p className="cn-meta">Nothing has run yet today.</p>}
        {done.map((h) => card(h, whenLabel(h.lastRun!.startedAt).replace('today ', ''), outcomeOf(h.lastRun!).tone, outcomeOf(h.lastRun!).label))}
      </section>
      {paused.length > 0 && <section className="cn-block"><h4 className="cn-label">Paused</h4>{paused.map((h) => card(h, '', 'paused', 'Paused'))}</section>}
    </>
  );
}

/** One season up close: Run now, Pause or Resume, Remove; when it runs; what it does; how its runs went. */
export function HabitPage({ habit, onBack, reload }: { habit: Habit; onBack: () => void; reload: () => void }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [msg, setMsg] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [prompt, setPrompt] = useState(habit.prompt);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => setPrompt(habit.prompt), [habit.id, habit.prompt]);
  useEffect(() => { void habitRuns(habit.id).then((r) => setRuns(r.data?.runs ?? [])); }, [habit.id, habit.lastRun?.id, habit.lastRun?.status]);
  const act = async (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => { const r = await fn(); setMsg(r.ok ? done : r.error ?? 'Failed'); reload(); return r.ok; };
  const running = habit.lastRun?.status === 'running' || habit.lastRun?.status === 'pending';
  return (
    <>
      <div className="cn-pane-head">
        <IconButton icon={ArrowLeft} label="Back to seasons" onClick={onBack} />
        <h3 className="cn-title grow truncate">{habit.name}</h3>
        <IconButton icon={Zap} label={running ? 'Already running' : 'Run now'} disabled={running} onClick={() => act(() => runHabit(habit.id), 'Started a run.')} />
        <IconButton icon={habit.enabled ? Pause : Play} label={habit.enabled ? 'Pause' : 'Resume'} onClick={() => act(() => setHabitEnabled(habit.id, !habit.enabled), habit.enabled ? 'Paused.' : 'Resumed.')} />
        <IconButton icon={Trash2} label="Remove" onClick={() => setConfirm(true)} />
      </div>
      <GlassOverlay open={confirm} onClose={() => setConfirm(false)} label="Remove season" className="cn-dialog">
        <div className="cn-form">
          <h2 className="cn-title">Remove {habit.name}?</h2>
          <p className="cn-meta">Its run history goes with it.</p>
          <div className="cn-actions"><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" onClick={async () => { if (await act(() => removeHabit(habit.id), 'Removed.')) onBack(); else setConfirm(false); }}>Remove</Button></div>
        </div>
      </GlassOverlay>
      <div className="pv-card cn-card">
        <Row label="Runs"><span className="cn-text">{habit.enabled ? automationScheduleLabel(habit) : 'Paused'}</span></Row>
        {habit.enabled && <Row label="Next"><span className="cn-text">{nextLabel(habit.nextDue) ?? 'No upcoming run'}</span></Row>}
      </div>
      <section className="cn-block"><h4 className="cn-label">What it does</h4>
        <textarea className="st-input cn-prompt" value={prompt} aria-label="What it does" onChange={(e) => setPrompt(e.target.value)} />
        {prompt !== habit.prompt && <div className="cn-actions"><Button onClick={() => setPrompt(habit.prompt)}>Revert</Button><Button variant="primary" disabled={!prompt.trim()} onClick={() => act(() => setHabitPrompt(habit.id, prompt.trim()), 'Saved.')}>Save</Button></div>}
      </section>
      {msg && <p className="cn-meta" role="status">{msg}</p>}
      <section className="cn-block"><h4 className="cn-label">Recent runs</h4>
        {runs?.length === 0 && <p className="cn-meta">It hasn&rsquo;t run yet.</p>}
        {runs?.slice(0, 10).map((r) => {
          const o = outcomeOf(r), detail = r.error || r.summary;
          return (
            <div key={r.id} className={`cn-runrow${open === r.id ? ' is-open' : ''}`}>
              <button type="button" className="cn-runrow-head" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
                <Dot tone={o.tone} /><span className="cn-text grow truncate">{o.label}</span><span className="cn-meta">{whenLabel(r.startedAt)}</span>
              </button>
              {open === r.id && (
                <div className="cn-runrow-body">
                  {detail ? (r.error ? <p className="cn-text">{r.error}</p> : <Markdown text={r.summary ?? ''} />) : <p className="cn-meta">No report from this run.</p>}
                  {!r.sessionId && r.url && <Button variant="ghost" icon={ExternalLink} onClick={() => window.open(r.url!, '_blank', 'noopener')}>Open the run</Button>}
                  {r.sessionId && <Button variant="ghost" icon={ExternalLink} onClick={() => { history.pushState(null, '', `?chat=${encodeURIComponent(r.sessionId!)}`); window.dispatchEvent(new PopStateEvent('popstate')); }}>Open the run</Button>}
                </div>
              )}
            </div>
          );
        })}
      </section>
    </>
  );
}

const KINDS: { value: ScheduleKind; label: string }[] = [{ value: 'daily', label: 'Daily' }, { value: 'weekdays', label: 'Weekdays' }, { value: 'weekly', label: 'Weekly' }, { value: 'hourly', label: 'Hourly' }];
const MINUTES = [0, 15, 30, 45];

/** A season written by hand: name, what it does, and when. It becomes an automation owned by this Canopy. */
export function NewHabitPage({ canopy, onBack, onCreated }: { canopy: CanopyDetail; onBack: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [kind, setKind] = useState<ScheduleKind>('daily');
  const [time, setTime] = useState('09:00');
  const [minute, setMinute] = useState(0);
  const [day, setDay] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ready = !!name.trim() && !!prompt.trim() && !busy;
  const create = async () => {
    if (!ready) return;
    setBusy(true); setErr('');
    const t = { ...newTrigger('time'), scheduleKind: kind, time, minute, dayOfWeek: day };
    const r = await createHabit({
      name: name.trim().slice(0, 80), prompt: prompt.trim(), cwd: canopy.cwd ?? "", agent: canopy.id, canopy: canopy.id, model: null, mode: 'auto',
      workspace: { mode: 'current' }, triggers: [t], missedRunGraceMinutes: DEFAULT_GRACE_MINUTES, enabled: true,
    });
    setBusy(false);
    if (!r.ok || !r.data) { setErr(r.error ?? 'Could not add the season.'); return; }
    onCreated(r.data.id);
  };
  return (
    <>
      <div className="cn-pane-head">
        <IconButton icon={ArrowLeft} label="Back to seasons" onClick={onBack} />
        <h3 className="cn-title grow">New season</h3>
        <Button variant="primary" disabled={!ready} onClick={create}>Create</Button>
      </div>
      <input className="st-input" value={name} maxLength={80} placeholder="Name" aria-label="Name" autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void create(); }} />
      <div className="pv-card cn-card">
        <div className="cn-stack">
          <div className="cn-row-title">Repeats</div>
          <Segmented label="Repeats" value={kind} onChange={setKind} options={KINDS} className="cn-seg-wide" />
          <div className="cn-when">
            {kind === 'weekly' && <><span className="cn-meta">on</span><select className="st-input cn-select" aria-label="Day" value={day} onChange={(e) => setDay(Number(e.target.value))}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></>}
            <span className="cn-meta">at</span>
            {kind === 'hourly'
              ? <select className="st-input cn-select" aria-label="Minute" value={minute} onChange={(e) => setMinute(Number(e.target.value))}>{MINUTES.map((m) => <option key={m} value={m}>:{pad(m)}</option>)}</select>
              : <input type="time" className="st-input cn-select" aria-label="Time" value={time} required onChange={(e) => { if (e.target.value) setTime(e.target.value); }} />}
          </div>
        </div>
      </div>
      <section className="cn-block"><h4 className="cn-label">What it does</h4>
        <textarea className="st-input cn-prompt" value={prompt} maxLength={4000} aria-label="What it does" placeholder="What it should do on each run, and when it is worth telling you about." onChange={(e) => setPrompt(e.target.value)} />
      </section>
      {err && <p role="alert" className="cn-error cn-error-in">{err}</p>}
    </>
  );
}
