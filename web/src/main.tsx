import { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, BarChart3, Clock, LayoutDashboard, MessageSquare, Search, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Agents } from './Agents';
import { Chat } from './Chat';
import { Insights } from './Insights.tsx';
import { Overview } from './Overview';
import { Palette } from './Palette';
import { Scrubber } from './Scrubber';
import { Timeline } from './Timeline';
import { PageHeader } from './ui';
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
      <nav aria-label="Primary" className="shell-nav">
        <div className="shell-brand">
          <Activity size={16} />
          <span>Agent Watch</span>
        </div>
        <ul className="shell-list">
          {NAV.map(({ id, label, icon: Icon }) => (
            <li key={id}>
              <button type="button" onClick={() => setView(id)} aria-current={id === view ? 'page' : undefined} className="shell-row">
                <Icon size={16} />{label}
                {id === 'overview' && waitingTotal > 0 && <span className="shell-count">{waitingTotal}</span>}
              </button>
            </li>
          ))}
        </ul>
        <div className="shell-section">
          <div className="shell-section-label">Machines</div>
          <ul className="shell-list">
            {MACHINES.map((m) => (
              <li key={m.host} className="shell-host">
                <span className="shell-dot" style={{ background: m.color }} />
                <span>{m.host}</span>
                <span className="shell-host-counts">
                  <span className={counts[m.host].working ? 'text-working' : ''} title="working">{counts[m.host].working}</span>
                  <span className={counts[m.host].waiting ? 'text-waiting' : ''} title="waiting">{counts[m.host].waiting}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="shell-foot">
          <button type="button" onClick={openPalette} className="shell-search">
            <Search size={14} />Search <kbd>Ctrl K</kbd>
          </button>
          <div className="shell-status">
            <span>
              <span className="shell-dot" style={{ background: connected ? 'var(--done)' : 'var(--stale)' }} />
              {connected ? 'Live' : 'Disconnected'}
            </span>
            <span className="shell-clock">{clockText(clock)}</span>
          </div>
        </div>
      </nav>

      <div className="shell-main">
        <main className="shell-content">
          <div className="mx-auto max-w-[1400px]">
            {(view === 'chat' || view === 'timeline') && <PageHeader title={nav.label} subtitle={view === 'chat' && session ? `${session.project ?? session.session_id}` : nav.sub} />}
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
          <footer className="shell-footer">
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
