import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { motion, useReducedMotion } from 'motion/react';
import { Chat } from './Chat';
import { Home } from './Home';
import { Palette } from './Palette';
import { RightPanel } from './RightPanel';
import { Sidebar } from './Sidebar';
import { NewChatPage, listenForNewChat } from './NewSession';
import { StatusStrip } from './StatusStrip';
import { Settings, applyAppearance, useSettings } from './Settings';
import { formatKeys, resolveBindings } from './shortcuts';
import { useShortcuts } from './useShortcuts';
import type { Handlers } from './useShortcuts';
import { leafSpring } from './ui/motion';
import { useAgentSounds } from './sound';
import { useLive } from './useLive';
import { useLiveSessions } from './useSession';
import { liveIdFromKey } from './api';
import { MODELS } from './models';
import { LIMITS, ReopenRail, Splitter, BP_NAV, BP_PANEL, shellGeometry, useLayout, useViewportWidth } from './layout';
import { Tabs } from './Tabs';

const MOCK = new URLSearchParams(location.search).get('mock') === '1';
const NAV_KEY = 'canopy.nav';
const PANEL_KEY = 'canopy.panel';
const TABS_KEY = 'canopy.tabs';

const readTabs = (): string[] => {
  try {
    const raw = localStorage.getItem(TABS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string' && k !== 'home') : [];
  } catch {
    return [];
  }
};

const readNav = (): string => {
  const chat = new URLSearchParams(location.search).get('chat');
  return chat || localStorage.getItem(NAV_KEY) || 'home';
};

function App() {
  const { state, connected, live, range, t, setT, goLive, events, fetchEvents } = useLive();
  const [settings, updateSettings] = useSettings();
  const reduce = useReducedMotion();
  const [active, setActive] = useState(readNav);
  const [tabKeys, setTabKeys] = useState(() => {
    const tabs = readTabs();
    const nav = readNav();
    if (nav !== 'home' && !tabs.includes(nav)) return [nav, ...tabs];
    return tabs;
  });
  const activeRef = useRef(active);
  activeRef.current = active;
  const tabKeysRef = useRef(tabKeys);
  tabKeysRef.current = tabKeys;
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem(PANEL_KEY) !== '0');
  const [palette, setPalette] = useState(false);
  // The New chat page replaces the center view; undefined cwd means use the default folder.
  const [newChat, setNewChatPage] = useState<{ cwd?: string } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [wall, setWall] = useState(Date.now());
  const [layout, setLayout] = useLayout();
  const vw = useViewportWidth();
  // On narrow windows the Canopy panel covers the chat, so it starts closed; opening it is a deliberate choice.
  useEffect(() => { if (window.innerWidth < BP_PANEL) setPanelOpen(false); }, []);
  const [listDrawerOpen, setListDrawerOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  useAgentSounds(state, live && settings.sound);

  useEffect(() => {
    const id = setInterval(() => setWall(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const h = () => {
      const key = readNav();
      setActive(key);
      if (key !== 'home') setTabKeys((tabs) => (tabs.includes(key) ? tabs : [...tabs, key]));
    };
    window.addEventListener('popstate', h);
    return () => window.removeEventListener('popstate', h);
  }, []);
  useEffect(() => { void fetchEvents(); }, [fetchEvents]);
  useEffect(() => applyAppearance(settings), [settings]);
  useEffect(() => { localStorage.setItem(PANEL_KEY, panelOpen ? '1' : '0'); }, [panelOpen]);
  useEffect(() => {
    localStorage.setItem(NAV_KEY, active);
    const p = new URLSearchParams(location.search);
    if (active === 'home') p.delete('chat'); else p.set('chat', active);
    const q = p.toString();
    history.replaceState(null, '', q ? `?${q}` : location.pathname);
  }, [active]);
  useEffect(() => { localStorage.setItem(TABS_KEY, JSON.stringify(tabKeys)); }, [tabKeys]);

  const home = active === 'home';
  const { sessions: lives } = useLiveSessions();
  const openChat = useCallback((key: string) => {
    setTabKeys((tabs) => (tabs.includes(key) ? tabs : [...tabs, key]));
    setActive(key);
    setNewChatPage(null);
  }, []);
  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<string | { key?: string }>).detail;
      const key = typeof d === 'string' ? d : d?.key;
      if (key) openChat(key);
    };
    window.addEventListener('canopy:open-chat', onOpen);
    return () => window.removeEventListener('canopy:open-chat', onOpen);
  }, [openChat]);
  const goHome = useCallback(() => { setActive('home'); setNewChatPage(null); }, []);
  useEffect(() => listenForNewChat((d) => setNewChatPage({ cwd: d.cwd })), []);
  const closeTab = useCallback((key: string) => {
    if (key === 'home') return;
    const tabs = tabKeysRef.current;
    const i = tabs.indexOf(key);
    if (i < 0) return;
    if (activeRef.current === key) {
      const next = tabs[i + 1] ?? tabs[i - 1] ?? 'home';
      setActive(next);
    }
    setTabKeys(tabs.filter((k) => k !== key));
  }, []);
  // A chat deleted in the sidebar closes its tab and leaves the palette.
  const [deleted, setDeleted] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem('canopy.deleted') ?? '[]') as string[]); } catch { return new Set(); }
  });
  useEffect(() => {
    const onDeleted = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      setDeleted((d) => new Set(d).add(key));
      closeTab(key);
    };
    window.addEventListener('canopy:deleted', onDeleted);
    return () => window.removeEventListener('canopy:deleted', onDeleted);
  }, [closeTab]);
  const paletteSessions = useMemo(() => Object.fromEntries(Object.entries(state.sessions).filter(([k]) => !deleted.has(k))), [state.sessions, deleted]);
  const togglePanel = useCallback(() => setPanelOpen((o) => !o), []);
  const openNewChat = useCallback(() => setNewChatPage({}), []);
  const openSettings = useCallback(() => { setPalette(false); setSettingsOpen(true); }, []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const closePalette = useCallback(() => setPalette(false), []);

  const handlers = useMemo<Handlers>(() => ({
    'app.settings': openSettings,
    'app.palette': () => { if (!settingsOpen) setPalette((p) => !p); },
    'app.home': goHome,
    'app.toggleCanopy': togglePanel,
    'session.new': openNewChat,
  }), [openSettings, goHome, togglePanel, openNewChat, settingsOpen]);
  useShortcuts(handlers, settings.bindings);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.body.dataset.awCapturing === '1') return;
      if (e.isComposing) return;
      if (!e.ctrlKey && !e.metaKey) return;
      if (document.querySelector('[role="dialog"],[aria-modal="true"]')) return;
      const tabs = tabKeysRef.current;
      const cur = activeRef.current;
      if (e.key === 'Tab' && tabs.length === 0) return;
      if ((e.key === 'w' || e.key === 'W') && cur !== 'home') {
        e.preventDefault();
        e.stopPropagation();
        closeTab(cur);
        return;
      }
      if (e.key === 'Tab') {
        const cycle = ['home', ...tabs];
        const i = cycle.indexOf(cur);
        if (i < 0) return;
        e.preventDefault();
        e.stopPropagation();
        const next = e.shiftKey ? cycle[(i - 1 + cycle.length) % cycle.length] : cycle[(i + 1) % cycle.length];
        setActive(next);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [closeTab]);

  const keys = resolveBindings(settings.bindings);
  const panelLabel = panelOpen ? 'Hide Canopy panel' : 'Show Canopy panel';
  const navLabel = layout.navOpen ? 'Hide menu' : 'Show menu';
  const listLabel = layout.listOpen ? 'Hide chat list' : 'Show chat list';
  const defaultModel = MODELS.find((m) => m.id === settings.sessions.model);
  const commands = [
    { id: 'new', label: 'New chat', keys: formatKeys(keys['session.new']), run: openNewChat },
    { id: 'home', label: 'Home', keys: formatKeys(keys['app.home']), run: goHome },
    { id: 'settings', label: 'Settings', keys: formatKeys(keys['app.settings']), run: openSettings },
    { id: 'panel', label: panelLabel, keys: formatKeys(keys['app.toggleCanopy']), run: togglePanel },
    { id: 'nav', label: navLabel, run: () => setLayout({ navOpen: !layout.navOpen, ...(layout.navOpen ? {} : { navPinned: vw < BP_NAV }) }) },
    { id: 'list', label: listLabel, run: () => setLayout({ listOpen: !layout.listOpen }) },
    ...(defaultModel ? [{ id: 'model-current', label: `Default model: ${defaultModel.label}`, status: true as const, run: () => {} }] : []),
    ...MODELS.filter((m) => m.id !== settings.sessions.model).map((m) => ({
      id: `model-${m.id}`,
      label: `Set default model to ${m.label}`,
      run: () => updateSettings({ sessions: { ...settings.sessions, model: m.id } }),
    })),
  ];

  const clock = MOCK || !live ? t : wall;
  const liveId = liveIdFromKey(active);
  const managed = liveId ? lives.find((s) => s.id === liveId) : undefined;
  const hookKey = managed?.claudeSessionId
    ? Object.keys(state.sessions).find((k) => state.sessions[k].session_id === managed.claudeSessionId)
    : undefined;
  const session = home ? null : state.sessions[hookKey ?? active] ?? null;
  const showPanel = !home && panelOpen;
  const geom = shellGeometry(layout, vw, showPanel, listDrawerOpen);
  const { navW, listW, panelOverlay } = geom;
  const panelGrid = panelOverlay || !showPanel ? '0px' : `${layout.panel}px`;

  useEffect(() => {
    if (!geom.listDrawer) setListDrawerOpen(false);
  }, [geom.listDrawer]);

  useEffect(() => {
    if (!showPanel || !panelOverlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"],[aria-modal="true"]')) setPanelOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showPanel, panelOverlay]);

  useEffect(() => {
    if (!listDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"],[aria-modal="true"]')) setListDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [listDrawerOpen]);

  const shellCls = [
    'aw-app',
    dragging ? 'is-dragging' : '',
    geom.navRail ? 'is-nav-rail' : '',
    geom.listDrawer ? 'is-list-drawer' : '',
    listDrawerOpen ? 'is-list-drawer-open' : '',
    panelOverlay ? 'is-panel-overlay' : '',
    showPanel && panelOverlay ? 'is-panel-overlay-open' : '',
  ].filter(Boolean).join(' ');

  return (
    <div
      className={shellCls}
      style={{
        gridTemplateColumns: `${navW}px ${listW}px minmax(480px, 1fr) ${panelGrid}`,
        '--panel-w': `${layout.panel}px`,
        '--list-drawer-w': `${layout.list}px`,
        '--aw-list-drawer-left': `${navW}px`,
      } as React.CSSProperties}
    >
      <Sidebar state={state} now={clock} activeKey={home ? null : active} home={home} onHome={goHome}
        onOpen={(key) => { openChat(key); if (geom.listDrawer) setListDrawerOpen(false); }}
        onNewChat={openNewChat} onSettings={openSettings}
        onSearch={() => setPalette(true)} searchKeys={formatKeys(keys['app.palette'])}
        navOpen={layout.navOpen} listOpen={!geom.listDrawer && layout.listOpen} navRail={geom.navRail}
        navPinned={layout.navPinned}
        onPinNav={() => setLayout({ navPinned: !layout.navPinned })}
        listDrawer={geom.listDrawer} listDrawerOpen={listDrawerOpen}
        onCollapseNav={() => setLayout({ navOpen: false })}
        onCollapseList={() => (geom.listDrawer ? setListDrawerOpen(false) : setLayout({ listOpen: false }))}
        footer={<StatusStrip connected={connected} clock={clock} />} />
      {geom.showNavSplitter && <Splitter left={navW} label="Resize menu" value={layout.nav} min={LIMITS.nav[0]} max={LIMITS.nav[1]} onChange={(v) => setLayout({ nav: v })} onDragging={setDragging} />}
      {geom.showListSplitter && <Splitter left={navW + listW} label="Resize chat list" value={layout.list} min={LIMITS.list[0]} max={LIMITS.list[1]} onChange={(v) => setLayout({ list: v })} onDragging={setDragging} />}
      {geom.showPanelSplitter && <Splitter left={`calc(100% - ${layout.panel}px)`} label="Resize Canopy panel" value={layout.panel} min={LIMITS.panel[0]} max={LIMITS.panel[1]} grow={-1} onChange={(v) => setLayout({ panel: v })} onDragging={setDragging} />}
      {listDrawerOpen && (
        <button type="button" className="aw-drawer-scrim" aria-label="Close chat list" onClick={() => setListDrawerOpen(false)} />
      )}
      {showPanel && panelOverlay && (
        <button type="button" className="aw-drawer-scrim aw-panel-scrim" aria-label="Close Canopy panel" onClick={() => setPanelOpen(false)} />
      )}
      <div className="aw-center">
        <ReopenRail layout={layout} onChange={setLayout} geom={geom} />
        <Tabs active={active} tabKeys={tabKeys} state={state} lives={lives}
          onActivate={openChat}
          onClose={closeTab} onReorder={setTabKeys} onNewChat={openNewChat}
          listDrawer={geom.listDrawer}
          onOpenListDrawer={() => setListDrawerOpen(true)} />
        <main id="main" tabIndex={-1} className="flex h-full min-h-0 flex-col outline-none">
          {newChat ? (
            <NewChatPage key={newChat.cwd ?? 'default'} initialCwd={newChat.cwd} state={state}
              onStarted={openChat} onCancel={() => setNewChatPage(null)} />
          ) : home ? (
            <Home state={state} events={events} range={range} t={t} live={live} now={clock}
              onScrub={setT} onLive={goLive} onOpen={openChat} />
          ) : (
            <Chat session={session} sessionKey={active} state={state} live={live} active
              onOpenTree={panelOpen ? undefined : () => setPanelOpen(true)} />
          )}
        </main>
      </div>
      <motion.aside aria-label="Canopy panel" className="aw-panel" initial={false} inert={!showPanel}
        animate={{ width: panelOverlay ? (showPanel ? layout.panel : 0) : (showPanel ? layout.panel : 0) }}
        transition={reduce || dragging ? { duration: 0 } : leafSpring}>
        <div className="aw-panel-inner">
          <RightPanel session={session} open={showPanel} onClose={() => setPanelOpen(false)} />
        </div>
      </motion.aside>
      <Palette open={palette} sessions={paletteSessions} onClose={closePalette} commands={commands}
        onPick={(key) => { setPalette(false); openChat(key); }} />
      <Settings open={settingsOpen} onClose={closeSettings} settings={settings} onChange={updateSettings} />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
