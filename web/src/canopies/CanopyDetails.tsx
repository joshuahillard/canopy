import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { HabitPage, HabitsToday, NewHabitPage, resultLine } from './Habits';
import { MemoryList, RootsEditor } from './CanopyFiles';
import { liveKey } from '../api';
import { nextLabel, whenLabel, type CanopyChat, type CanopyDetail, type Habit } from './api';

export type DetailTab = 'overview' | 'habits' | 'sessions' | 'roots' | 'memory';
const TABS: { id: DetailTab; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'habits', label: 'Seasons' }, { id: 'sessions', label: 'Branches' }, { id: 'roots', label: 'Roots' }, { id: 'memory', label: 'Rings' },
];

interface Props { detail: CanopyDetail; chat: CanopyChat | null; habits: Habit[] | null; reloadHabits: () => void; tab: DetailTab; onTab: (t: DetailTab) => void; busy: boolean }

/** The right panel: what this Canopy is for, its habits, the sessions it launched, its roots and memory. */
export function CanopyDetails({ detail, chat, habits, reloadHabits, tab, onTab, busy }: Props) {
  const [habitId, setHabitId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  useEffect(() => { setHabitId(null); setCreating(false); }, [detail.id, tab]);
  const habit = habits?.find((h) => h.id === habitId) ?? null;
  const nextRun = habits?.filter((h) => h.enabled && h.nextDue).map((h) => h.nextDue as string).sort()[0] ?? null;
  const tabs = useRef<Partial<Record<DetailTab, HTMLButtonElement | null>>>({});
  const onKey = (e: KeyboardEvent) => {
    const at = TABS.findIndex((t) => t.id === tab);
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (at + 1) % TABS.length : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (at + TABS.length - 1) % TABS.length : -1;
    if (to < 0) return;
    e.preventDefault();
    onTab(TABS[to].id);
    tabs.current[TABS[to].id]?.focus();
  };
  return (
    <div className="cn-panel">
      <div className="cn-tabs" role="tablist" aria-label="Canopy details" onKeyDown={onKey}>
        {TABS.map((t) => <button key={t.id} ref={(el) => { tabs.current[t.id] = el; }} type="button" role="tab" id={`cn-tab-${t.id}`} aria-selected={tab === t.id} aria-controls="cn-tabpanel" tabIndex={tab === t.id ? 0 : -1} className="st-tab" onClick={() => onTab(t.id)}>{t.label}</button>)}
      </div>
      <div className="cn-panel-body" role="tabpanel" id="cn-tabpanel" aria-labelledby={`cn-tab-${tab}`}>
        {tab === 'overview' && (
          <>
            <section className="cn-block"><h3 className="cn-label">Job</h3><p className="cn-text">{detail.job ?? 'No job written yet.'}</p></section>
            <section className="cn-block"><h3 className="cn-label">Status</h3><p className="cn-text">{busy ? 'Running now' : 'Idle'}{nextRun ? ` · next run ${nextLabel(nextRun)}` : ''}</p></section>
            <section className="cn-block"><h3 className="cn-label">Model</h3><p className="cn-text">{detail.model || 'Default'}{detail.effort ? ` · ${detail.effort} effort` : ''}</p></section>
            <section className="cn-block"><h3 className="cn-label">Recent runs</h3>
              {!chat?.runs.length && <p className="cn-meta">No season runs yet.</p>}
              {chat?.runs.slice(0, 5).map((r) => (
                <button key={r.sessionId} type="button" className="cn-item" onClick={() => document.getElementById(`cn-run-${r.sessionId}`)?.scrollIntoView({ block: 'center' })}>
                  <span className="cn-item-top"><span className="truncate cn-text">{r.title}</span><span className="cn-meta">{whenLabel(r.startedAt)}</span></span>
                  {r.resultLine && <span className="cn-meta cn-clamp">{r.resultLine}</span>}
                </button>
              ))}
            </section>
          </>
        )}
        {tab === 'habits' && (creating
          ? <NewHabitPage canopy={detail} onBack={() => setCreating(false)} onCreated={(id) => { reloadHabits(); setCreating(false); setHabitId(id); }} />
          : habit
            ? <HabitPage habit={habit} onBack={() => setHabitId(null)} reload={reloadHabits} />
            : <HabitsToday habits={habits ?? []} onOpen={setHabitId} onNew={() => setCreating(true)} />)}
        {tab === 'sessions' && (
          <>
            {!chat?.runs.length && <p className="cn-meta">This Canopy has not launched any branches.</p>}
            {chat?.runs.map((r) => (
              <button key={r.sessionId} type="button" className="cn-item" title="Open this session" onClick={() => { if (r.url) { window.open(r.url, '_blank', 'noopener'); return; } history.pushState(null, '', `?chat=${encodeURIComponent(liveKey(r.sessionId))}`); window.dispatchEvent(new PopStateEvent('popstate')); }}>
                <span className="cn-item-top"><span className="truncate cn-text">{r.title}</span><span className="cn-meta">{whenLabel(r.startedAt)}</span></span>
                {r.resultLine && <span className="cn-meta cn-clamp">{r.resultLine}</span>}
              </button>
            ))}
          </>
        )}
        {tab === 'roots' && <RootsEditor id={detail.id} />}
        {tab === 'memory' && <MemoryList id={detail.id} />}
      </div>
    </div>
  );
}
