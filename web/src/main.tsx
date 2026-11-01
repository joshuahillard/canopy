import { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Inspector } from './Inspector';
import { Palette } from './Palette';
import { Scrubber } from './Scrubber';
import { useAgentSounds } from './sound';
import { useLive } from './useLive';
import { Lanes, kindOf, laneOrder } from './Lanes';
import type { Selection } from './Lanes';

const MOCK = new URLSearchParams(location.search).get('mock') === '1';

const clockText = (ms: number) => new Date(ms).toLocaleTimeString([], { hour12: false });

function App() {
  const { state, connected, live, range, t, setT, goLive } = useLive();
  const [selected, setSelected] = useState<Selection>(null);
  const [palette, setPalette] = useState(false);
  const [wall, setWall] = useState(Date.now());
  useAgentSounds(state, live);

  useEffect(() => {
    const id = setInterval(() => setWall(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const waiting = useMemo(
    () => Object.values(state.sessions).filter((s) => kindOf(s) === 'waiting').length,
    [state],
  );
  const effective = useMemo<Selection>(() => {
    if (selected && state.sessions[selected.key]) return selected;
    const order = laneOrder(state);
    return order.find((o) => !o.agentId && kindOf(state.sessions[o.key]) === 'waiting') ?? order[0] ?? null;
  }, [state, selected]);
  const session = effective ? state.sessions[effective.key] : undefined;

  const openPalette = useCallback(() => setPalette(true), []);
  const closePalette = useCallback(() => setPalette(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (palette || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.key !== 'j' && e.key !== 'k') return;
      const order = laneOrder(state);
      if (!order.length) return;
      const i = order.findIndex((o) => o.key === effective?.key && o.agentId === effective?.agentId);
      const next = e.key === 'j' ? Math.min(order.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1);
      setSelected(order[next]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, effective, palette]);

  return (
    <div className="flex h-full flex-col">
      <div aria-hidden className={`fixed inset-x-0 top-0 z-50 h-0.5 ${connected ? 'bg-transparent' : 'bg-amber'}`} />
      <header className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 border-b border-line px-3">
        <h1 className="m-0 font-heading text-base font-medium tracking-[-0.02em]">Agent Watch</h1>
        <p className={`m-0 text-sm ${waiting ? 'text-accent' : 'text-dim'}`} aria-live="polite">
          {waiting ? `${waiting} waiting on you` : 'all working'}
        </p>
        <div className="flex items-center justify-end gap-4 font-mono text-[13px] tabular-nums text-dim">
          <span>{clockText(MOCK || !live ? t : wall)}</span>
          <button type="button" onClick={openPalette} className="hidden text-faint transition-colors hover:text-ink md:block">Ctrl K</button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <Lanes state={state} selected={effective} onSelect={setSelected} at={MOCK || !live ? t : undefined} />
        <aside aria-label="Session trail" className="flex min-h-0 flex-1 flex-col border-t border-line bg-panel md:w-[480px] md:flex-none md:border-l md:border-t-0">
          {session
            ? <Inspector key={`${effective!.key}/${effective!.agentId ?? ''}`} session={session} subagentId={effective!.agentId} />
            : <p className="m-0 p-5 text-sm text-faint">Select a lane to read its trail.</p>}
        </aside>
      </div>
      <footer className="shrink-0 border-t border-line">
        <Scrubber range={range} t={t} live={live} onChange={setT} onLive={goLive} />
      </footer>
      <Palette open={palette} sessions={state.sessions} onOpen={openPalette} onClose={closePalette}
        onPick={(key, agentId) => { setSelected({ key, agentId }); setPalette(false); }} />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
