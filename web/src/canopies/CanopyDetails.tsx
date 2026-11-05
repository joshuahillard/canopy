import { useEffect, useState } from 'react';
import { ArrowLeft, Pause, Play, Save } from 'lucide-react';
import { Button } from '../ui';
import { Markdown } from '../markdown';
import { automationScheduleLabel, triggerLabel, type Run } from '../automations/model';
import { getMemory, getSoul, habitRuns, nextLabel, putSoul, runHabit, setHabitEnabled, whenLabel, type CanopyChat, type CanopyDetail, type Habit } from './api';

export type DetailTab = 'overview' | 'habits' | 'sessions' | 'soul' | 'memory';
const TABS: { id: DetailTab; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'habits', label: 'Habits' }, { id: 'sessions', label: 'Sessions' }, { id: 'soul', label: 'Soul' }, { id: 'memory', label: 'Memory' },
];

const resultOf = (r: Run | null) => !r ? 'No runs yet' : r.status === 'failed' ? `Failed${r.error ? `: ${r.error}` : ''}` : r.needsInput || r.status === 'waiting' ? 'Needs you' : r.status === 'running' || r.status === 'pending' ? 'Running' : r.summary?.split('\n')[0] || (r.status === 'done' ? 'Done' : r.status);

interface Props { detail: CanopyDetail; chat: CanopyChat | null; habits: Habit[] | null; reloadHabits: () => void; tab: DetailTab; onTab: (t: DetailTab) => void; busy: boolean }

/** The right panel: what this Canopy is for, its habits, the sessions it launched, its soul and memory. */
export function CanopyDetails({ detail, chat, habits, reloadHabits, tab, onTab, busy }: Props) {
  const [habitId, setHabitId] = useState<string | null>(null);
  useEffect(() => setHabitId(null), [detail.id, tab]);
  const habit = habits?.find((h) => h.id === habitId) ?? null;
  const nextRun = habits?.filter((h) => h.enabled && h.nextDue).map((h) => h.nextDue as string).sort()[0] ?? null;
  return (
    <div className="cn-panel">
      <div className="cn-tabs" role="tablist" aria-label="Canopy details">
        {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`cn-tab${tab === t.id ? ' is-on' : ''}`} onClick={() => onTab(t.id)}>{t.label}</button>)}
      </div>
      <div className="cn-panel-body">
        {tab === 'overview' && (
          <>
            <section className="cn-block"><h3 className="cn-label">Job</h3><p className="cn-text">{detail.job ?? 'No job written yet.'}</p></section>
            <section className="cn-block"><h3 className="cn-label">Status</h3><p className="cn-text">{busy ? 'Running now' : 'Idle'}{nextRun ? ` · next run ${nextLabel(nextRun)}` : ''}</p></section>
            <section className="cn-block"><h3 className="cn-label">Model</h3><p className="cn-text">{detail.model || 'Default'}{detail.effort ? ` · ${detail.effort} effort` : ''}</p></section>
            <section className="cn-block"><h3 className="cn-label">Recent runs</h3>
              {!chat?.runs.length && <p className="cn-meta">No habit runs yet.</p>}
              {chat?.runs.slice(0, 5).map((r) => (
                <button key={r.sessionId} type="button" className="cn-item" onClick={() => document.getElementById(`cn-run-${r.sessionId}`)?.scrollIntoView({ block: 'center' })}>
                  <span className="cn-item-top"><span className="truncate cn-text">{r.title}</span><span className="cn-meta">{whenLabel(r.startedAt)}</span></span>
                  {r.resultLine && <span className="cn-meta cn-clamp">{r.resultLine}</span>}
                </button>
              ))}
            </section>
          </>
        )}
        {tab === 'habits' && (habit
          ? <HabitPage habit={habit} onBack={() => setHabitId(null)} reload={reloadHabits} />
          : <>
              {habits?.length === 0 && <p className="cn-meta">No habits yet. Add one in Automations and choose this Canopy as its agent.</p>}
              {habits?.map((h) => (
                <button key={h.id} type="button" className="cn-item" onClick={() => setHabitId(h.id)}>
                  <span className="cn-item-top"><span className="truncate cn-text">{h.name}</span><span className="cn-chip">{h.enabled ? 'On' : 'Paused'}</span></span>
                  <span className="cn-meta">{automationScheduleLabel(h)}{h.enabled && h.nextDue ? ` · next ${nextLabel(h.nextDue)}` : ''}</span>
                  <span className="cn-meta cn-clamp">Last: {resultOf(h.lastRun)}</span>
                </button>
              ))}
            </>)}
        {tab === 'sessions' && (
          <>
            {!chat?.runs.length && <p className="cn-meta">This Canopy has not launched any sessions.</p>}
            {chat?.runs.map((r) => (
              <button key={r.sessionId} type="button" className="cn-item" title="Open this session" onClick={() => { history.pushState(null, '', `?chat=${encodeURIComponent(r.sessionId)}`); window.dispatchEvent(new PopStateEvent('popstate')); }}>
                <span className="cn-item-top"><span className="truncate cn-text">{r.title}</span><span className="cn-meta">{whenLabel(r.startedAt)}</span></span>
                {r.resultLine && <span className="cn-meta cn-clamp">{r.resultLine}</span>}
              </button>
            ))}
          </>
        )}
        {tab === 'soul' && <SoulPane id={detail.id} />}
        {tab === 'memory' && <MemoryPane id={detail.id} />}
      </div>
    </div>
  );
}

function HabitPage({ habit, onBack, reload }: { habit: Habit; onBack: () => void; reload: () => void }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { void habitRuns(habit.id).then((r) => setRuns(r.data?.runs ?? [])); }, [habit.id, habit.lastRun?.id]);
  const act = async (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => { const r = await fn(); setMsg(r.ok ? done : r.error ?? 'Failed'); reload(); };
  return (
    <>
      <div className="cn-pane-head"><Button variant="ghost" icon={ArrowLeft} onClick={onBack}>Habits</Button></div>
      <h3 className="cn-title">{habit.name}</h3>
      <section className="cn-block"><h3 className="cn-label">Schedule</h3>{habit.triggers.map((t) => <p key={t.id} className="cn-text">{triggerLabel(t)}</p>)}
        <p className="cn-meta">{habit.enabled ? (habit.nextDue ? `Next run ${nextLabel(habit.nextDue)}` : 'No upcoming run') : 'Paused'}</p></section>
      <div className="cn-actions cn-actions-start">
        <Button variant="primary" icon={Play} onClick={() => act(() => runHabit(habit.id), 'Started a run.')}>Run now</Button>
        <Button icon={habit.enabled ? Pause : Play} onClick={() => act(() => setHabitEnabled(habit.id, !habit.enabled), habit.enabled ? 'Paused.' : 'Resumed.')}>{habit.enabled ? 'Pause' : 'Resume'}</Button>
      </div>
      {msg && <p className="cn-meta" role="status">{msg}</p>}
      <section className="cn-block"><h3 className="cn-label">Recent runs</h3>
        {runs?.length === 0 && <p className="cn-meta">No runs yet.</p>}
        {runs?.slice(0, 8).map((r) => (
          <div key={r.id} className="cn-item cn-item-static">
            <span className="cn-item-top"><span className="cn-text">{whenLabel(r.startedAt)}</span><span className="cn-chip">{r.status}</span></span>
            <span className="cn-meta cn-clamp">{resultOf(r)}</span>
          </div>
        ))}
      </section>
    </>
  );
}

function SoulPane({ id }: { id: string }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    setSaved(null); setMsg('');
    void getSoul(id).then((r) => { if (r.ok && r.data) { setSaved(r.data.text); setText(r.data.text); } else setMsg(r.error ?? 'SOUL.md could not be read.'); });
  }, [id]);
  const save = async () => {
    const r = await putSoul(id, text);
    if (r.ok) { setSaved(text); setMsg('Saved. The previous version is kept next to it as a .bak file.'); } else setMsg(r.error ?? 'Could not save');
  };
  return (
    <>
      <div className="cn-pane-head"><span className="cn-title">SOUL.md</span><span className="grow" /><Button variant="primary" icon={Save} disabled={saved === null || text === saved} onClick={save}>Save</Button></div>
      <textarea className="st-input cn-soul" value={text} aria-label="SOUL.md" spellCheck={false} disabled={saved === null} onChange={(e) => setText(e.target.value)} />
      {msg && <p className="cn-meta" role="status">{msg}</p>}
    </>
  );
}

function MemoryPane({ id }: { id: string }) {
  const [files, setFiles] = useState<{ path: string; text: string | null }[] | null>(null);
  useEffect(() => { setFiles(null); void getMemory(id).then((r) => setFiles(r.data?.files ?? [])); }, [id]);
  return (
    <>
      {files?.length === 0 && <p className="cn-meta">No memory files for this Canopy.</p>}
      {files?.map((f) => (
        <section key={f.path} className="cg-glass cn-run">
          <span className="cn-title">{f.path.split(/[\\/]/).pop()}</span>
          {f.text === null ? <p className="cn-meta">This file could not be read.</p> : <Markdown text={f.text} />}
        </section>
      ))}
    </>
  );
}
