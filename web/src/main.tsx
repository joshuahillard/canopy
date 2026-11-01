import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PanelLeftClose, PanelLeftOpen, Search, Settings as SettingsIcon } from 'lucide-react';
import { Home } from './Home';
import { Palette } from './Palette';
import { Panes } from './Panes';
import { RightPanel } from './RightPanel';
import { NewSessionDialog, Sidebar } from './Sidebar';
import { StatusStrip } from './StatusStrip';
import { Tabs, tabId } from './Tabs';
import { Settings, applyAppearance, useSettings } from './Settings';
import { formatKeys, resolveBindings } from './shortcuts';
import { useShortcuts } from './useShortcuts';
import type { Handlers } from './useShortcuts';
import { IconButton } from './ui';
import { useAgentSounds } from './sound';
import { useLive } from './useLive';

const MOCK = new URLSearchParams(location.search).get('mock') === '1';

type Nav = { tabs: string[]; active: string; split: string | null };

const NAV_KEY = 'agentwatch.nav';
const SIDEBAR_KEY = 'agentwatch.sidebar';

const validNav = (v: unknown): Nav | null => {
  const o = v as Nav | null;
  if (!o || !Array.isArray(o.tabs) || !o.tabs.every((k) => typeof k === 'string')) return null;
  if (typeof o.active !== 'string' || !(o.active === 'home' || o.active === 'settings' || o.tabs.includes(o.active))) return null;
  if (o.split !== null && typeof o.split !== 'string') return null;
  return { tabs: o.tabs, active: o.active, split: o.split };
};

const readNav = (): Nav => {
  const p = new URLSearchParams(location.search);
  if (!p.has('tabs') && !p.has('active')) {
    try { const n = validNav(JSON.parse(localStorage.getItem(NAV_KEY) ?? 'null')); if (n) return n; } catch { /* bad stored nav */ }
  }
  const dec = (v: string) => { try { return decodeURIComponent(v); } catch { return v; } };
  const tabs = (p.get('tabs') ?? '').split(',').filter(Boolean).map(dec);
  const active = p.get('active') && dec(p.get('active')!);
  const split = p.get('split');
  return {
    tabs,
    active: active && (active === 'home' || active === 'settings' || tabs.includes(active)) ? active : 'home',
    split: split === null ? null : dec(split),
  };
};

function App() {
  const { state, connected, live, range, t, setT, goLive, events, fetchEvents } = useLive();
  const [settings, updateSettings] = useSettings();
  const [nav, setNav] = useState<Nav>(readNav);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === '1');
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
  useEffect(() => applyAppearance(settings), [settings]);
  useEffect(() => { localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0'); }, [collapsed]);
  useEffect(() => { localStorage.setItem(NAV_KEY, JSON.stringify(nav)); }, [nav]);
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
  const refocusTab = useRef(false);
  const closeTabKb = useCallback((key: string) => {
    refocusTab.current = !!document.activeElement?.closest('[role="tablist"]');
    closeTab(key);
  }, [closeTab]);
  useEffect(() => {
    if (!refocusTab.current) return;
    refocusTab.current = false;
    document.getElementById(tabId(nav.active))?.focus();
  }, [nav.active]);
  const toggleSplit = useCallback(() => {
    setNav((n) => {
      if (n.active === 'home' || n.active === 'settings') return n;
      if (n.split !== null) return { ...n, split: null };
      return { ...n, split: n.tabs.find((k) => k !== n.active) ?? '' };
    });
    setFocused('left');
  }, []);
  const pickRight = useCallback((key: string) => {
    setNav((n) => ({ ...n, split: key, tabs: n.tabs.includes(key) ? n.tabs : [...n.tabs, key] }));
  }, []);
  const closeRight = useCallback(() => { setNav((n) => ({ ...n, split: null })); setFocused('left'); }, []);

  const cycle = useCallback((d: number) => {
    setNav((n) => {
      const order = ['home', ...n.tabs];
      const i = Math.max(0, order.indexOf(n.active));
      return { ...n, active: order[(i + d + order.length) % order.length] };
    });
  }, []);
  const zoom = useCallback((step: number | null) => {
    updateSettings({ zoom: step === null ? 1 : Math.min(2, Math.max(0.5, Math.round((settings.zoom + step) * 10) / 10)) });
  }, [settings.zoom, updateSettings]);

  const handlers = useMemo<Handlers>(() => {
    const h: Handlers = {
      'app.settings': () => activate('settings'),
      'app.palette': () => setPalette((p) => !p),
      'app.toggleSidebar': () => setCollapsed((c) => !c),
      'app.toggleRightPanel': () => setRightOpen((o) => !o),
      'session.new': () => setNewOpen(true),
      'tab.close': () => { if (nav.active === 'settings') activate('home'); else if (nav.active !== 'home') closeTabKb(nav.active); },
      'tab.closeOthers': () => setNav((n) => ({ ...n, tabs: n.tabs.filter((k) => k === n.active), split: n.split === n.active ? n.split : null })),
      'tab.closeAll': () => setNav({ tabs: [], active: 'home', split: null }),
      'tab.next': () => cycle(1),
      'tab.cycleNext': () => cycle(1),
      'tab.prev': () => cycle(-1),
      'tab.cyclePrev': () => cycle(-1),
      'tab.home': () => activate('home'),
      'tab.activateLast': () => { const k = nav.tabs[nav.tabs.length - 1]; if (k) activate(k); },
      'pane.splitRight': toggleSplit,
      'pane.close': () => { if (nav.split !== null) closeRight(); },
      'pane.focusLeft': () => { if (nav.split !== null) setFocused('left'); },
      'pane.focusRight': () => { if (nav.split !== null) setFocused('right'); },
      'view.zoomIn': () => zoom(0.1),
      'view.zoomOut': () => zoom(-0.1),
      'view.zoomReset': () => zoom(null),
    };
    for (let n = 1; n <= 8; n++) {
      h[`tab.activate${n}` as 'tab.activate1'] = () => { const k = nav.tabs[n - 1]; if (k) activate(k); };
    }
    return h;
  }, [nav, activate, closeTabKb, closeRight, toggleSplit, cycle, zoom]);
  useShortcuts(handlers, settings.bindings);

  const openPalette = useCallback(() => setPalette(true), []);
  const closePalette = useCallback(() => setPalette(false), []);
  const clock = MOCK || !live ? t : wall;
  const now = clock;

  const onSettings = nav.active === 'settings';
  const home = nav.active === 'home';
  const bare = home || onSettings;
  const split = !bare && nav.split !== null;
  const focusKey = bare ? null : split && focused === 'right' && nav.split ? nav.split : nav.active;
  const focusSession = useMemo(() => (focusKey ? state.sessions[focusKey] ?? null : null), [state, focusKey]);

  return (
    <div className="aw-app" style={{ gridTemplateColumns: `${collapsed ? '48px' : '260px'} minmax(0, 1fr) auto` }}>
      <div className={`flex h-full min-h-0 flex-col ${collapsed ? 'border-r border-border' : ''}`} style={{ background: 'var(--bg)' }}>
        {collapsed ? (
          <div className="flex flex-1 flex-col items-center gap-1 px-2 pt-2">
            <IconButton icon={Search} label="Search" onClick={openPalette} />
          </div>
        ) : (
          <div className="min-h-0 flex-1">
            <Sidebar state={state} now={now} activeKey={bare ? null : nav.active} onOpen={openSession}
              onSearch={openPalette} onNewSession={() => setNewOpen(true)} />
          </div>
        )}
        <div className={`flex border-t border-border px-2 ${collapsed ? 'flex-col items-center gap-1 py-2' : 'h-10 items-center gap-1'}`}>
          <IconButton icon={SettingsIcon} active={onSettings} onClick={() => activate('settings')}
            label={`Settings (${formatKeys(resolveBindings(settings.bindings)['app.settings'])})`} />
          <IconButton icon={collapsed ? PanelLeftOpen : PanelLeftClose} onClick={() => setCollapsed((c) => !c)}
            label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} />
        </div>
      </div>
      <div className="aw-center">
        <Tabs state={state} tabs={nav.tabs} active={nav.active} onActivate={activate} onClose={closeTabKb}
          split={split} onToggleSplit={toggleSplit} rightOpen={rightOpen} onToggleRight={() => setRightOpen((o) => !o)} />
        <main id="main" tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
          <div className="aw-content">
            <div id="tabpanel" role="tabpanel" className="h-full min-h-0 overflow-auto"
              {...(onSettings ? { 'aria-label': 'Settings' } : { 'aria-labelledby': tabId(nav.active) })}>
              {onSettings ? (
                <Settings settings={settings} onChange={updateSettings} />
              ) : home ? (
                <Home state={state} events={events} range={range} t={t} live={live} now={now}
                  onScrub={setT} onLive={goLive} onOpen={openSession} />
              ) : (
                <Panes state={state} live={live} left={nav.active} right={nav.split} focused={focused}
                  onFocus={setFocused} onCloseRight={closeRight} onPickRight={pickRight}
                  onOpenTree={() => setRightOpen(true)} onSplit={toggleSplit} />
              )}
            </div>
          </div>
        </main>
      </div>
      <RightPanel session={focusSession} open={rightOpen} onClose={() => setRightOpen(false)} />
      <div className="aw-strip">
        <StatusStrip connected={connected} state={state} live={live} clock={clock} onLive={goLive} />
      </div>
      <Palette open={palette} sessions={state.sessions} onOpen={openPalette} onClose={closePalette}
        onPick={(key) => { setPalette(false); openSession(key); }} />
      <NewSessionDialog open={newOpen} onClose={() => setNewOpen(false)} state={state} onStarted={openSession} />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
