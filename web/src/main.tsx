import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AnimatePresence, motion } from 'motion/react';
import { Activity, GitFork, KanbanSquare, WifiOff, History } from 'lucide-react';
import { Board } from './Board';
import { Flow } from './Flow';
import { Timeline } from './Timeline';
import { NowProvider } from './ui';
import { useLive } from './useLive';

const VIEWS = [
  { id: 'board', label: 'Board', Icon: KanbanSquare },
  { id: 'timeline', label: 'Timeline', Icon: History },
  { id: 'flow', label: 'Flow', Icon: GitFork },
] as const;
type ViewId = (typeof VIEWS)[number]['id'];

const params = new URLSearchParams(location.search);
const MOCK = params.get('mock') === '1';
const initialView = (VIEWS.find((v) => v.id === params.get('view'))?.id ?? 'board') as ViewId;

function App() {
  const { state, connected } = useLive(MOCK, 4);
  const [view, setView] = useState<ViewId>(initialView);
  const [picked, setPicked] = useState<string | null>(params.get('session'));

  const sessions = useMemo(
    () => Object.values(state.sessions).sort((a, b) =>
      Number(a.status === 'ended') - Number(b.status === 'ended') || Date.parse(b.last_seen) - Date.parse(a.last_seen)),
    [state],
  );
  const live = sessions.filter((s) => s.status === 'working').length;
  const selected = sessions.find((s) => s.key === picked) ?? sessions.find((s) => s.status === 'working') ?? sessions[0];

  useEffect(() => {
    const u = new URL(location.href);
    u.searchParams.set('view', view);
    history.replaceState(null, '', u);
  }, [view]);

  return (
    <NowProvider>
      <header className="sticky top-0 z-10 border-b border-white/[0.06] bg-bg/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1500px] items-center gap-5 px-5 py-3">
          <div className="flex items-center gap-2">
            <Activity size={18} className="text-accent" />
            <h1 className="text-[15px] font-semibold tracking-tight">Agent Watch</h1>
          </div>
          <nav className="flex gap-1 rounded-xl bg-white/[0.04] p-1" aria-label="Views">
            {VIEWS.map(({ id, label, Icon }) => (
              <button key={id} onClick={() => setView(id)} aria-pressed={view === id}
                className={`relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${view === id ? 'text-ink' : 'text-faint hover:text-muted'}`}>
                {view === id && <motion.span layoutId="tab" className="absolute inset-0 rounded-lg bg-hover ring-1 ring-white/10" transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }} />}
                <Icon size={14} className="relative" /><span className="relative">{label}</span>
              </button>
            ))}
          </nav>
          {view !== 'board' && sessions.length > 0 && (
            <select aria-label="Session" value={selected?.key} onChange={(e) => setPicked(e.target.value)}
              className="min-w-0 max-w-[340px] truncate rounded-lg border border-white/10 bg-panel px-2.5 py-1.5 text-[13px] text-ink">
              {sessions.map((s) => (
                <option key={s.key} value={s.key}>{s.host} / {s.project ?? s.session_id.slice(0, 8)} ({s.status})</option>
              ))}
            </select>
          )}
          <div className="ml-auto flex items-center gap-3 text-xs text-faint">
            <span>{live} working</span>
            <AnimatePresence>
              {!connected && (
                <motion.span initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
                  className="flex items-center gap-1.5 rounded-full bg-amber/15 px-2.5 py-1 font-medium text-amber">
                  <WifiOff size={12} /> disconnected
                </motion.span>
              )}
            </AnimatePresence>
            {MOCK && <span className="rounded-full bg-white/5 px-2.5 py-1 font-medium text-muted">mock</span>}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] px-5 py-6">
        {sessions.length === 0 && view === 'board' && (
          <p className="py-24 text-center text-sm text-faint">Waiting for the first hook event.</p>
        )}
        {view === 'board' && <Board state={state} />}
        {view === 'timeline' && <Timeline session={selected} />}
        {view === 'flow' && <Flow session={selected} />}
      </main>
    </NowProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
