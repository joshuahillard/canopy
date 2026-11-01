import { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, BarChart3, Clock, LayoutDashboard, MessageSquare, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Agents } from './Agents';
import { Chat } from './Chat';
import { Insights } from './Insights.tsx';
import { Overview } from './Overview';
import { Palette } from './Palette';
import { Scrubber } from './Scrubber';
import { Timeline } from './Timeline';
import { useAgentSounds } from './sound';
import { useLive } from './useLive';
import type { Session } from './shared';

const MOCK = new URLSearchParams(location.search).get('mock') === '1';

type View = 'overview' | 'agents' | 'chat' | 'timeline' | 'insights';
const NAV: { id: View; label: string; sub: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Overview', sub: 'What is happening across both machines right now.', icon: LayoutDashboard },
  { id: 'agents', label: 'Agents', sub: 'Every session and subagent, with its current work.', icon: Users },
  { id: 'chat', label: 'Chat', sub: 'The selected session as a conversation.', icon: MessageSquare },
  { id: 'timeline', label: 'Timeline', sub: 'The day as bars. Drag the scrubber to replay it.', icon: Clock },
  { id: 'insights', label: 'Insights', sub: 'What the system saw, and the rule it suggests.', icon: BarChart3 },
];
const MACHINES = [
  { host: 'MAIN-PC', color: 'var(--main)' },
  { host: 'STREAM-PC', color: 'var(--stream)' },
];

const params = () => new URLSearchParams(location.search);
const readView = (): View => {
  const v = params().get('view') as View | null;
  return NAV.some((n) => n.id === v) ? v! : 'overview';
};
const clockText = (ms: number) => new Date(ms).toLocaleTimeString([], { hour12: false });

function App() {
  const { state, connected, live, range, t, setT, goLive, events, fetchEvents } = useLive();
  const [view, setViewState] = useState<View>(readView);
  const [sel, setSelState] = useState<string | null>(() => params().get('session'));
  const [palette, setPalette] = useState(false);
  const [wall, setWall] = useState(Date.now());
  useAgentSounds(state, live);

  useEffect(() => {
    const id = setInterval(() => setWall(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const h = () => { setViewState(readView()); setSelState(params().get('session')); };
    window.addEventListener('popstate', h);
    return () => window.removeEventListener('popstate', h);
  }, []);
  useEffect(() => { void fetchEvents(); }, [fetchEvents]);

  const push = useCallback((nextView: View, nextSel: string | null) => {
    const p = params();
    p.set('view', nextView);
    if (nextSel) p.set('session', nextSel); else p.delete('session');
    history.pushState(null, '', `?${p.toString()}`);
    setViewState(nextView);
    setSelState(nextSel);
  }, []);
  const setView = useCallback((v: View) => push(v, sel), [push, sel]);
  const select = useCallback((key: string) => push(view, key), [push, view]);
  const open = useCallback((key: string, v: 'chat' | 'agents' = 'chat') => push(v, key), [push]);

  const sessions = useMemo(() => Object.values(state.sessions), [state]);
  const session: Session | null = useMemo(() => {
    if (sel && state.sessions[sel]) return state.sessions[sel];
    const alive = sessions.filter((s) => s.status !== 'ended');
    return alive.find((s) => s.status === 'waiting') ?? alive[0] ?? sessions[0] ?? null;
  }, [state, sel, sessions]);
  const effectiveKey = session?.key ?? null;

  const counts = useMemo(() => {
    const out: Record<string, { working: number; waiting: number }> = {};
    for (const m of MACHINES) out[m.host] = { working: 0, waiting: 0 };
    for (const s of sessions) {
      const c = out[s.host];
      if (!c) continue;
      if (s.status === 'working') c.working++;
      if (s.status === 'waiting') c.waiting++;
    }
    return out;
  }, [sessions]);
  const waitingTotal = Object.values(counts).reduce((n, c) => n + c.waiting, 0);

  const openPalette = useCallback(() => setPalette(true), []);
  const closePalette = useCallback(() => setPalette(false), []);
  const nav = NAV.find((n) => n.id === view)!;
  const clock = MOCK || !live ? t : wall;

  return (
    <div className="flex h-full">
      <nav aria-label="Primary" className="flex w-[220px] shrink-0 flex-col border-r border-border bg-surface px-3 py-5">
        <div className="mb-6 flex items-center gap-2 px-2">
          <Activity size={20} className="text-working" />
          <span className="text-base font-semibold">Agent Watch</span>
        </div>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {NAV.map(({ id, label, icon: Icon }) => {
            const active = id === view;
            return (
              <li key={id}>
                <button type="button" onClick={() => setView(id)} aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors duration-[180ms] ${active ? 'bg-surface-2 font-medium text-text' : 'text-text-2 hover:bg-surface-2 hover:text-text'}`}>
                  <Icon size={16} />{label}
                  {id === 'overview' && waitingTotal > 0 && (
                    <span className="ml-auto rounded-full bg-waiting/15 px-2 text-xs font-medium text-waiting">{waitingTotal}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-6 px-2">
          <div className="label mb-2 uppercase tracking-wide">Machines</div>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {MACHINES.map((m) => (
              <li key={m.host} className="flex items-center gap-2 text-[13px]">
                <span className="h-2 w-2 rounded-full" style={{ background: m.color }} />
                <span className="text-text">{m.host}</span>
                <span className="ml-auto flex gap-2 text-xs text-text-2">
                  <span className="text-working" title="working">{counts[m.host].working}</span>
                  <span className={counts[m.host].waiting ? 'text-waiting' : 'text-text-3'} title="waiting">{counts[m.host].waiting}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="label mt-2 flex justify-end gap-2"><span>working</span><span>waiting</span></div>
        </div>
        <div className="mt-auto flex flex-col gap-3 px-2">
          <button type="button" onClick={openPalette} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-[13px] text-text-2 transition-colors duration-[180ms] hover:bg-surface-2">
            Search sessions <kbd className="text-xs text-text-3">Ctrl K</kbd>
          </button>
          <div className="flex items-center justify-between">
            <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${connected ? 'bg-done/15 text-done' : 'bg-stale/15 text-stale'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-done' : 'bg-stale'}`} />
              {connected ? 'Live' : 'Disconnected'}
            </span>
            <span className="text-[13px] tabular-nums text-text-2">{clockText(clock)}</span>
          </div>
        </div>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <main className="min-h-0 flex-1 overflow-y-auto p-8">
          <div className="mx-auto max-w-[1400px]">
            <header className="mb-6">
              <h1 className="page-title">{nav.label}</h1>
              <p className="page-sub">{view === 'chat' && session ? `${session.project ?? session.session_id}` : nav.sub}</p>
            </header>
            <div key={view} className="enter">
              {view === 'overview' && <Overview state={state} events={events} range={range} onOpen={open} />}
              {view === 'agents' && <Agents state={state} selected={effectiveKey} onSelect={select} onOpen={(k) => open(k, 'chat')} />}
              {view === 'chat' && <Chat session={session} state={state} live={live} />}
              {view === 'timeline' && <Timeline state={state} events={events} range={range} t={t} live={live} onScrub={setT} onLive={goLive} selected={effectiveKey} onSelect={select} />}
              {view === 'insights' && <Insights state={state} events={events} now={MOCK || !live ? t : wall} onOpen={(k) => open(k, 'chat')} />}
            </div>
          </div>
        </main>
        {view !== 'timeline' && (
          <footer className="shrink-0 border-t border-border bg-surface">
            <Scrubber range={range} t={t} live={live} onChange={setT} onLive={goLive} />
          </footer>
        )}
      </div>
      <Palette open={palette} sessions={state.sessions} onOpen={openPalette} onClose={closePalette}
        onPick={(key) => { setPalette(false); open(key, 'chat'); }} />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
