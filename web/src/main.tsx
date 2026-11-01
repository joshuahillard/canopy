import { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Home } from './Home';
import { Palette } from './Palette';
import { Panes } from './Panes';
import { RightPanel } from './RightPanel';
import { NewSessionDialog, Sidebar } from './Sidebar';
import { StatusStrip } from './StatusStrip';
import { Tabs } from './Tabs';
import { useAgentSounds } from './sound';
import { useLive } from './useLive';

const MOCK = new URLSearchParams(location.search).get('mock') === '1';

type Nav = { tabs: string[]; active: string; split: string | null };

const readNav = (): Nav => {
  const p = new URLSearchParams(location.search);
  const dec = (v: string) => { try { return decodeURIComponent(v); } catch { return v; } };
  const tabs = (p.get('tabs') ?? '').split(',').filter(Boolean).map(dec);
  const active = p.get('active') && dec(p.get('active')!);
  const split = p.get('split');
  return {
    tabs,
    active: active && (active === 'home' || tabs.includes(active)) ? active : 'home',
    split: split === null ? null : dec(split),
  };
};

function App() {
  const { state, connected, live, range, t, setT, goLive, events, fetchEvents } = useLive();
  const [nav, setNav] = useState<Nav>(readNav);
  const [focused, setFocused] = useState<'left' | 'right'>('left');
  const [rightOpen, setRightOpen] = useState(() => localStorage.getItem('aw.right') !== '0');
  const [palette, setPalette] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [wall, setWall] = useState(Date.now());
  useAgentSounds(state, live);

  useEffect(() => {
    const id = setInterval(() => setWall(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const h = () => setNav(readNav());
    window.addEventListener('popstate', h);
    return () => window.removeEventListener('popstate', h);
  }, []);
  useEffect(() => { void fetchEvents(); }, [fetchEvents]);
  useEffect(() => { localStorage.setItem('aw.right', rightOpen ? '1' : '0'); }, [rightOpen]);

  useEffect(() => {
    const p = new URLSearchParams(location.search);
    p.delete('view'); p.delete('session');
    if (nav.tabs.length) p.set('tabs', nav.tabs.map(encodeURIComponent).join(',')); else p.delete('tabs');
    if (nav.active !== 'home') p.set('active', encodeURIComponent(nav.active)); else p.delete('active');
    if (nav.split !== null) p.set('split', encodeURIComponent(nav.split)); else p.delete('split');
    const q = p.toString();
    history.replaceState(null, '', q ? `?${q}` : location.pathname);
  }, [nav]);

  const openSession = useCallback((key: string) => {
    setNav((n) => ({ ...n, tabs: n.tabs.includes(key) ? n.tabs : [...n.tabs, key], active: key }));
    setFocused('left');
  }, []);
  const activate = useCallback((key: string) => setNav((n) => ({ ...n, active: key })), []);
  const closeTab = useCallback((key: string) => {
    setNav((n) => {
      const i = n.tabs.indexOf(key);
      if (i < 0) return n;
      const tabs = n.tabs.filter((k) => k !== key);
      const active = n.active === key ? (tabs[i] ?? tabs[i - 1] ?? 'home') : n.active;
      return { tabs, active, split: n.split === key ? null : n.split };
    });
  }, []);
  const toggleSplit = useCallback(() => {
    setNav((n) => {
      if (n.active === 'home') return n;
      if (n.split !== null) return { ...n, split: null };
      return { ...n, split: n.tabs.find((k) => k !== n.active) ?? '' };
    });
    setFocused('left');
  }, []);
  const pickRight = useCallback((key: string) => {
    setNav((n) => ({ ...n, split: key, tabs: n.tabs.includes(key) ? n.tabs : [...n.tabs, key] }));
  }, []);
  const closeRight = useCallback(() => { setNav((n) => ({ ...n, split: null })); setFocused('left'); }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        if (nav.active !== 'home') closeTab(nav.active);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const order = ['home', ...nav.tabs];
        const i = Math.max(0, order.indexOf(nav.active));
        activate(order[(i + (e.shiftKey ? order.length - 1 : 1)) % order.length]);
      } else if (e.key === '\\') {
        e.preventDefault();
        toggleSplit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nav, closeTab, activate, toggleSplit]);

  const openPalette = useCallback(() => setPalette(true), []);
  const closePalette = useCallback(() => setPalette(false), []);
  const clock = MOCK || !live ? t : wall;
  const now = clock;

  const home = nav.active === 'home';
  const split = !home && nav.split !== null;
  const focusKey = home ? null : split && focused === 'right' && nav.split ? nav.split : nav.active;
  const focusSession = useMemo(() => (focusKey ? state.sessions[focusKey] ?? null : null), [state, focusKey]);

  return (
    <div className="aw-app">
      <Sidebar state={state} now={now} activeKey={home ? null : nav.active} onOpen={openSession}
        onSearch={openPalette} onNewSession={() => setNewOpen(true)} />
      <div className="aw-center">
        <Tabs state={state} tabs={nav.tabs} active={nav.active} onActivate={activate} onClose={closeTab}
          split={split} onToggleSplit={toggleSplit} rightOpen={rightOpen} onToggleRight={() => setRightOpen((o) => !o)} />
        <div className="aw-content">
          {home ? (
            <Home state={state} events={events} range={range} t={t} live={live} now={now}
              onScrub={setT} onLive={goLive} onOpen={openSession} />
          ) : (
            <Panes state={state} live={live} left={nav.active} right={nav.split} focused={focused}
              onFocus={setFocused} onCloseRight={closeRight} onPickRight={pickRight}
              onOpenTree={() => setRightOpen(true)} onSplit={toggleSplit} />
          )}
        </div>
      </div>
      <RightPanel session={focusSession} open={rightOpen} onClose={() => setRightOpen(false)} />
      <div className="aw-strip">
        <StatusStrip connected={connected} state={state} live={live} clock={clock} onLive={goLive} />
      </div>
      <Palette open={palette} sessions={state.sessions} onOpen={openPalette} onClose={closePalette}
        onPick={(key) => { setPalette(false); openSession(key); }} />
      <NewSessionDialog open={newOpen} onClose={() => setNewOpen(false)} state={state} />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
