import { openTabFor } from './chatKeys';
import { startPhoneLock } from './phone/lock';
import { addTab, chatLabel, pruneTabs, rowKeyOf, tabsToClose } from './shell';
import type { CloseMode } from './shell';
import { STARRED_FILTER } from './qol/chatMarks';
import { useBuildReload } from './useBuildReload';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { motion, useReducedMotion } from 'motion/react';
import { Chat } from './Chat';
import { Palette } from './Palette';
import { RightPanel } from './RightPanel';
import { Sidebar } from './Sidebar';
import { listenForNewChat } from './NewSession';
import { StatusStrip } from './StatusStrip';
import { applyAppearance, useSettings } from './Settings';
import { call } from './settings/ui';
import { activeTheme, setActiveTheme, syncPackCss } from './themes/applyTheme';
import type { Theme } from '../../shared/theme';
import { formatKeys, resolveBindings } from './shortcuts';
import { useShortcuts } from './useShortcuts';
import type { Handlers } from './useShortcuts';
import { leafSpring } from './ui/motion';
import { useAgentSounds } from './sound';
import { useNotifications } from './qol/useNotifications';
import { KeyboardHelp } from './qol/Keyboard';
import { parseOpenChat } from './qol/keys';
import { ReconnectBanner } from './qol/ReconnectBanner';
import { Tour } from './qol/Tour';
import { BudgetWatch } from './qol/BudgetWatch';
import { AwayDigest } from './qol/AwayDigest';
import { useLive } from './useLive';
import { useLiveSessions, useTitles } from './useSession';
import { liveIdFromKey } from './api';
import type { LiveSessionInfo } from './api';
import type { State } from './shared';
import { MODELS } from './models';
import { LIMITS, ReopenRail, Splitter, BP_NAV, BP_LIST, BP_PHONE, FOLLOW_CHAT, shellGeometry, useFollowWorkers, useLayout, usePageLayout, useViewportWidth, centerColumnMin } from './layout';
import { workingWorkerIds } from './FlowPanel';
import { Tabs } from './Tabs';
import { ContextMenuHost } from './ui/ContextMenu';
import { mergeLive } from './Sidebar';
import { closeBoard, keepBoardUrl, openBoard, useBoardPage } from './board/route'; // board lane
import { closeInbox, keepInboxUrl, openInbox, useInboxPage } from './inbox/route';
import { openSettingsSection } from './connectors/route';
import { closeAutomations, keepAutomationsUrl, openAutomations, useAutomationsRoute } from './automationsRoute';
import { closeCanopy, keepCanopyUrl, useCanopyRoute, useProjectRoute } from './canopies/route';
import { ProjectPage } from './projects/ProjectPage';
import { closeBreeze, keepBreezeUrl, openBreeze, useBreezeRoute } from './breeze/route';
import { closeForest, keepForestUrl, openForest, useForestRoute } from './forest/route';
import { PhoneBar, type PhonePage } from './phone/PhoneBar';
import { useArchivedKeys, useDeletedKeys } from './archive';
import { linkItem } from './breeze/api';
import type { BreezeLink } from './breeze/BreezePage';
import { useCanopies } from './canopies/api';
import { CanopyView } from './canopies/CanopyView';
import { hostNames } from './machines';
import { useMachines } from './useMachines';
import { Onboarding } from './onboarding/Onboarding';
import { StatusBar } from './statusbar/StatusBar';
import { UpdateBubbles } from './updates/UpdateBubbles';
import { TerminalHost } from './terminal/TerminalHost';
import { useOldChats } from './qol/oldChats'; // qol lane
import TitleBar, { inDesktopApp, isMac } from './TitleBar';

const Home = lazy(() => import('./Home').then((m) => ({ default: m.Home })));
const NewChatPage = lazy(() => import('./NewSession').then((m) => ({ default: m.NewChatPage })));
const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })));
const ForestPage = lazy(() => import('./forest/ForestPage').then((m) => ({ default: m.ForestPage })));
const BreezePage = lazy(() => import('./breeze/BreezePage').then((m) => ({ default: m.BreezePage })));
const AutomationsPage = lazy(() => import('./automations/AutomationsPage').then((m) => ({ default: m.AutomationsPage })));
const InboxPage = lazy(() => import('./inbox/InboxView').then((m) => ({ default: m.InboxPage })));
const Board = lazy(() => import('./board/Board').then((m) => ({ default: m.Board }))); // board lane

// Same blocks as the boot skeleton in index.html (styles in ui/boot.css), so a page swap does not move anything.
const pageFallback = (
  <div className="aw-boot-home" role="status">
    <span className="aw-sk aw-boot-title" /><span className="aw-sk aw-boot-sub" />
    <div className="aw-boot-tiles" aria-hidden><span /><span /><span /><span /></div>
    <span className="aw-sk aw-boot-panel" />
    <span className="sr-only">Loading…</span>
  </div>
);
const chatFallback = (
  <div className="aw-boot-chat" role="status">
    <div className="aw-boot-chat-head" aria-hidden><span className="aw-sk aw-boot-chat-title" /><span className="aw-sk aw-boot-chat-meta" /></div>
    <div className="aw-boot-chat-log" aria-hidden>
      <span className="aw-sk aw-boot-bubble" />
      <span className="aw-sk" style={{ width: '92%' }} /><span className="aw-sk" style={{ width: '84%' }} /><span className="aw-sk" style={{ width: '60%' }} />
    </div>
    <span className="aw-sk aw-boot-composer" aria-hidden />
    <span className="sr-only">Loading chat…</span>
  </div>
);

const MOCK = new URLSearchParams(location.search).get('mock') === '1';
// ?setup=1 forces setup; e2e browsers skip it otherwise so scratch servers are not blocked.
const FORCE_SETUP = new URLSearchParams(location.search).get('setup') === '1';
const NAV_KEY = 'canopy.nav';
const PANEL_KEY = 'canopy.panel';
const TABS_KEY = 'canopy.tabs';
const FILTER_KEY = 'canopy.filter';

type Route = {
  active: string;
  listFilter: string;
  settingsOpen: boolean;
  settingsSection: string | null;
};

const readListFilter = (): string => {
  const p = new URLSearchParams(location.search);
  const view = p.get('view');
  if (view === 'archived') return 'archived';
  if (view === 'home') return 'all';
  if (view === 'chats') {
    const project = p.get('project');
    if (project) return project;
  }
  const saved = localStorage.getItem(FILTER_KEY);
  return saved && saved !== 'inbox' ? saved : 'all';
};

const parseRoute = (): Route => {
  const p = new URLSearchParams(location.search);
  const chat = p.get('chat');
  const view = p.get('view');
  if (view === 'settings' || view === 'health') {
    return {
      active: chat ?? 'home',
      listFilter: readListFilter(),
      settingsOpen: true,
      settingsSection: view === 'settings' ? p.get('section') : view,
    };
  }
  if (chat) {
    return { active: chat, listFilter: readListFilter(), settingsOpen: false, settingsSection: null };
  }
  const listFilter = readListFilter();
  const active = view === 'home' || !view || view === 'inbox' || view === 'archived' || view === 'chats' ? 'home' : localStorage.getItem(NAV_KEY) || 'home';
  return { active, listFilter, settingsOpen: false, settingsSection: null };
};

const buildSearch = (route: Route): string => {
  const p = new URLSearchParams();
  if (route.settingsOpen) {
    p.set('view', 'settings');
    if (route.settingsSection) p.set('section', route.settingsSection);
    if (route.active !== 'home') p.set('chat', route.active);
    return p.toString();
  }
  if (route.active !== 'home') {
    p.set('chat', route.active);
    return p.toString();
  }
  if (route.listFilter === 'archived') p.set('view', 'archived');
  else if (route.listFilter !== 'all') {
    p.set('view', 'chats');
    p.set('project', route.listFilter);
  } else p.set('view', 'home');
  return p.toString();
};

const syncUrl = (route: Route, push: boolean) => {
  const q = buildSearch(route);
  const url = q ? `?${q}` : location.pathname;
  if (url === location.search) return;
  if (push) history.pushState(null, '', url);
  else history.replaceState(null, '', url);
};

const chatKnown = (key: string, state: State, lives: LiveSessionInfo[]): boolean => {
  if (key === 'home') return true;
  if (state.sessions[key]) return true;
  const liveId = liveIdFromKey(key);
  if (liveId && lives.some((s) => s.id === liveId)) return true;
  return mergeLive(state, lives).some((r) => r.key === key);
};

const readTabs = (): string[] => {
  try {
    const raw = localStorage.getItem(TABS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string' && k !== 'home') : [];
  } catch {
    return [];
  }
};

function App() {
  useBuildReload();
  const { state: liveState, ready, connected, live, range, t, setT, goLive, events, fetchEvents } = useLive();
  const [state, loadOldChat, keepOldChats] = useOldChats(liveState); // qol lane: chats older than the replayed two days
  const [settings, updateSettings] = useSettings();
  const reduce = useReducedMotion();
  const initialRoute = parseRoute();
  const chatParam = new URLSearchParams(location.search).get('chat');
  const [active, setActive] = useState(chatParam ? 'home' : initialRoute.active);
  // A linked chat gets its tab now, so the tab bar does not appear later and push the page down.
  const [tabKeys, setTabKeys] = useState(() => { const tabs = readTabs(); return chatParam ? addTab(tabs, chatParam, [], {}) : tabs; });
  const [listFilter, setListFilter] = useState(initialRoute.listFilter);
  const [settingsOpen, setSettingsOpen] = useState(initialRoute.settingsOpen);
  const [settingsSection, setSettingsSection] = useState(initialRoute.settingsSection);
  const [chatNotFound, setChatNotFound] = useState<{ key: string; error: boolean } | null>(null);
  const [linkSettled, setLinkSettled] = useState(false);
  // A ?chat= link draws the chat skeleton, not Home, until the chat resolves or the user navigates.
  const [linkChat, setLinkChat] = useState(chatParam);
  useEffect(() => { const t = setTimeout(() => setLinkSettled(true), 3000); return () => clearTimeout(t); }, []);
  const activeRef = useRef(active);
  activeRef.current = active;
  // A chat is the page on screen (not Home, New chat, Board, Inbox, Automations or a Canopy), so Ctrl+W may close its tab.
  const chatShownRef = useRef(false);
  const linkTabbed = useRef<string | null>(null); // the ?chat= link whose tab is already added
  const tabKeysRef = useRef(tabKeys);
  tabKeysRef.current = tabKeys;
  const routeRef = useRef<Route>({ ...initialRoute, active: initialRoute.active });
  // qol lane: an older chat that is still loading, and a count that changes only when the user navigates.
  const opening = useRef<{ key: string } | null>(null);
  const navGen = useRef(0);
  const justStarted = useRef<string | null>(null);
  const applyingHistory = useRef(false);
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem(PANEL_KEY) !== '0');
  const [palette, setPalette] = useState(false);
  const [termOpen, setTermOpen] = useState(false);
  // With no chat, view or settings page in the URL, the app opens on the new-chat view; Home stays in the sidebar.
  const [newChat, setNewChatPage] = useState<{ cwd?: string; prompt?: string; breeze?: BreezeLink } | null>(() => {
    const p = new URLSearchParams(location.search);
    return MOCK || p.has('chat') || p.has('view') ? null : {};
  });
  const [wall, setWall] = useState(Date.now());
  const [savedLayout, setSavedLayout] = useLayout();
  const vw = useViewportWidth();
  const titles = useTitles();
  const { sessions: lives } = useLiveSessions();
  // A hook event stamped after the last one-second tick would read as from the future, and its chat as not working, until the next tick.
  const dataAt = useMemo(() => Date.now(), [state, lives]);
  // Below the docked width the panel is a sheet that starts closed on every load and every chat visit; the remembered choice is for docked widths only.
  const [sheetWanted, setSheetWanted] = useState(false);
  const narrowRef = useRef(false);
  useEffect(() => setSheetWanted(false), [active]);
  const [listDrawerOpen, setListDrawerOpen] = useState(false);
  // At phone width the sidebar is a drawer and a bottom bar reaches the pages.
  const phone = vw < BP_PHONE;
  const [phoneNav, setPhoneNav] = useState(false);
  const archivedKeys = useArchivedKeys();
  const deletedKeys = useDeletedKeys();
  const [dragging, setDragging] = useState(false);
  useAgentSounds(state, live && settings.sound);
  useNotifications(state, live);

  useEffect(() => {
    const id = setInterval(() => setWall(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const h = () => {
      setLinkChat(null);
      navGen.current++;
      applyingHistory.current = true;
      setNewChatPage(null);
      const route = parseRoute();
      routeRef.current = route;
      setListFilter(route.listFilter);
      setSettingsOpen(route.settingsOpen);
      setSettingsSection(route.settingsSection);
      const key = route.active;
      const show = () => {
        setChatNotFound(null);
        const tab = key === 'home' ? key : openTabFor(tabKeysRef.current, key, lives, state.sessions) ?? key;
        setActive(tab);
        if (key !== 'home') setTabKeys((tabs) => addTab(tabs, key, lives, state.sessions));
      };
      if (key !== 'home' && !chatKnown(key, state, lives)) {
        setActive('home');
        void loadOldChat(key).then((r) => {
          if (parseRoute().active !== key) return;
          if (r === 'ok') return show();
          setChatNotFound({ key, error: r === 'error' });
          setTabKeys((tabs) => tabs.filter((k) => k !== key));
        });
        applyingHistory.current = false;
        return;
      }
      show();
      applyingHistory.current = false;
    };
    window.addEventListener('popstate', h);
    return () => window.removeEventListener('popstate', h);
  }, [state, lives]);
  useEffect(() => {
    syncUrl(routeRef.current, false);
  }, []);
  const board = useBoardPage(); // board lane
  const inbox = useInboxPage();
  useEffect(() => { if (board.open) closeInbox(); }, [board.open]);
  const autoOpen = useAutomationsRoute();
  const breezeOpen = useBreezeRoute();
  const forestOpen = useForestRoute();
  const canopyId = useCanopyRoute();
  const [canopyList] = useCanopies();
  const projectFolder = useProjectRoute();
  const openCanopyRow = canopyId && !projectFolder ? canopyList?.canopies.find((c) => c.id === canopyId) ?? null : null;
  useEffect(() => { if (board.open || inbox.open || autoOpen || breezeOpen || forestOpen) closeCanopy(); }, [board.open, inbox.open, autoOpen, breezeOpen, forestOpen]);
  const [layout, setLayout] = usePageLayout(savedLayout, setSavedLayout, board.open || inbox.open || !!autoOpen || breezeOpen || forestOpen); // Settings is an overlay, not a page
  useEffect(() => { if (board.open || inbox.open) closeAutomations(); }, [board.open, inbox.open]);
  useEffect(() => { if (board.open || inbox.open || autoOpen || canopyId) closeBreeze(); }, [board.open, inbox.open, autoOpen, canopyId]);
  useEffect(() => { if (board.open || inbox.open || autoOpen || breezeOpen || canopyId) closeForest(); }, [board.open, inbox.open, autoOpen, breezeOpen, canopyId]);
  // A page opened from the nav replaces the new-chat screen; it is the default on a bare load and otherwise wins over pages.
  useEffect(() => { if (board.open || inbox.open || autoOpen || breezeOpen || forestOpen || canopyId) setNewChatPage(null); }, [board.open, inbox.open, autoOpen, breezeOpen, forestOpen, canopyId]);
  const machines = useMachines();
  const [forceSetup, setForceSetup] = useState(FORCE_SETUP);
  useEffect(() => {
    const chat = new URLSearchParams(location.search).get('chat');
    if (!chat || (opening.current && opening.current.key !== chat)) return;
    if (chatKnown(chat, state, lives)) {
      setLinkChat(null);
      setChatNotFound(null);
      const tab = openTabFor(tabKeysRef.current, chat, lives, state.sessions) ?? chat;
      setActive(tab);
      if (linkTabbed.current !== chat) { linkTabbed.current = chat; setTabKeys((tabs) => addTab(tabs, chat, lives, state.sessions)); }
      routeRef.current = { ...routeRef.current, active: tab };
      syncUrl({ ...routeRef.current, active: tab }, false);
      return;
    }
    if (justStarted.current === chat) return; // started a moment ago; the next session poll lists it
    // The stream's first state holds every live chat (even none), so an unknown link can look further back as soon as it lands.
    if (!ready && (!linkSettled || Object.keys(state.sessions).length === 0)) return;
    let stale = false;
    void loadOldChat(chat).then((r) => {
      // Found: the state change runs this effect again and opens the chat. Moved on or picked another chat: leave the new place alone.
      if (r === 'ok' || stale || opening.current || new URLSearchParams(location.search).get('chat') !== chat) return;
      setLinkChat(null);
      setActive('home');
      setTabKeys((tabs) => tabs.filter((k) => k !== chat));
      setChatNotFound({ key: chat, error: r === 'error' });
      routeRef.current = { ...routeRef.current, active: 'home', settingsOpen: false, settingsSection: null };
      syncUrl(routeRef.current, false);
    });
    return () => { stale = true; };
  }, [state, lives, linkSettled, ready]);
  useEffect(() => { void fetchEvents(); }, [fetchEvents]);
  useEffect(() => applyAppearance(settings), [settings]);
  // The active theme's colors are cached at apply time; reload them so an edited theme file takes effect on launch.
  // A theme this install does not offer (deleted, or a Maven account, which gets none) goes back to the default.
  useEffect(() => {
    void call<{ themes: { id: string; theme: Theme; pack?: boolean }[]; only: string | null }>('/api/themes').then((r) => {
      if (!r.data) return;
      const id = activeTheme()?.id;
      const t = r.data.themes.find((x) => x.id === (r.data!.only ?? id));
      if (t) setActiveTheme({ ...t, only: r.data.only === t.id });
      else if (id) setActiveTheme(null);
      else return;
      applyAppearance(settings);
    });
  }, []);
  useEffect(() => {
    localStorage.setItem(PANEL_KEY, panelOpen ? '1' : '0');
  }, [panelOpen]);
  useEffect(() => {
    localStorage.setItem(NAV_KEY, active);
    localStorage.setItem(FILTER_KEY, listFilter);
  }, [active, listFilter]);
  useEffect(() => { localStorage.setItem(TABS_KEY, JSON.stringify(tabKeys)); }, [tabKeys]);
  useEffect(() => keepOldChats([...tabKeys, active]), [tabKeys, active, keepOldChats]);

  const pushRoute = useCallback((patch: Partial<Route>) => {
    setLinkChat(null);
    navGen.current++;
    if (applyingHistory.current) return;
    if (patch.active !== undefined || patch.listFilter !== undefined) { closeBoard(); closeInbox(); closeAutomations(); closeBreeze(); closeForest(); closeCanopy(); } // board lane
    const next: Route = { ...routeRef.current, ...patch };
    routeRef.current = next;
    syncUrl(next, true);
    if (!next.settingsOpen) { keepBoardUrl(); keepInboxUrl(); keepAutomationsUrl(); keepBreezeUrl(); keepForestUrl(); keepCanopyUrl(); } // board lane
  }, []);

  const home = active === 'home';
  const openChat = useCallback((key: string, justCreated = false) => {
    if (justCreated) justStarted.current = key;
    const show = () => {
      setChatNotFound(null);
      const existing = openTabFor(tabKeysRef.current, key, lives, state.sessions);
      if (existing) { setActive(existing); setNewChatPage(null); pushRoute({ active: existing, settingsOpen: false, settingsSection: null }); return; }
      setTabKeys((tabs) => addTab(tabs, key, lives, state.sessions));
      setActive(key);
      setNewChatPage(null);
      pushRoute({ active: key, settingsOpen: false, settingsSection: null });
    };
    // A chat started a moment ago is not in the five-second session poll yet.
    if (justCreated || chatKnown(key, state, lives)) { opening.current = null; return show(); }
    const pick = { key };
    opening.current = pick;
    const gen = navGen.current;
    void loadOldChat(key).then((r) => {
      // Only act if nothing else navigated or was picked while the older chat loaded.
      if (opening.current !== pick) return;
      opening.current = null;
      if (navGen.current !== gen) return;
      if (r === 'ok') return show();
      setChatNotFound({ key, error: r === 'error' });
      setActive('home');
      setNewChatPage(null);
      pushRoute({ active: 'home', settingsOpen: false, settingsSection: null });
    });
  }, [state, lives, pushRoute, loadOldChat]);
  useEffect(() => {
    const onOpen = (e: Event) => {
      const { key, justCreated } = parseOpenChat((e as CustomEvent<string | { key?: string; justCreated?: boolean }>).detail);
      if (key) openChat(key, justCreated);
    };
    window.addEventListener('canopy:open-chat', onOpen);
    return () => window.removeEventListener('canopy:open-chat', onOpen);
  }, [openChat]);
  const goHome = useCallback(() => {
    if (['archived', STARRED_FILTER].includes(routeRef.current.listFilter ?? '')) {
      setListFilter('all');
      routeRef.current = { ...routeRef.current, listFilter: 'all' };
    }
    setActive('home');
    setNewChatPage(null);
    setChatNotFound(null);
    pushRoute({ active: 'home', settingsOpen: false, settingsSection: null });
  }, [pushRoute]);
  const changeListFilter = useCallback((filter: string) => {
    setListFilter(filter);
    routeRef.current = { ...routeRef.current, listFilter: filter };
    if (activeRef.current === 'home') pushRoute({ listFilter: filter, active: 'home', settingsOpen: false, settingsSection: null });
  }, [pushRoute]);
  useEffect(() => listenForNewChat((d) => setNewChatPage({ cwd: d.cwd, prompt: d.prompt })), []);
  const closeTab = useCallback((key: string) => {
    if (key === 'home') return;
    const tabs = tabKeysRef.current;
    const i = tabs.indexOf(key);
    if (i < 0) return;
    if (activeRef.current === key) {
      const next = tabs[i + 1] ?? tabs[i - 1] ?? 'home';
      setActive(next);
      pushRoute({ active: next, settingsOpen: false, settingsSection: null });
    }
    setTabKeys(tabs.filter((k) => k !== key));
  }, [pushRoute]);
  useEffect(() => { setTabKeys((tabs) => pruneTabs(tabs, lives, state.sessions)); }, [state, lives]);
  useEffect(() => {
    const h = (e: Event) => {
      const { key, mode } = (e as CustomEvent<{ key: string; mode: CloseMode }>).detail;
      const tabs = tabKeysRef.current;
      const gone = tabsToClose(tabs, key, mode);
      if (!gone.length) return;
      if (gone.includes(activeRef.current)) {
        const i = tabs.indexOf(activeRef.current);
        const next = tabs.slice(i + 1).find((t) => !gone.includes(t)) ?? tabs.slice(0, i).reverse().find((t) => !gone.includes(t)) ?? 'home';
        setActive(next);
        pushRoute({ active: next, settingsOpen: false, settingsSection: null });
      }
      setTabKeys(tabs.filter((k) => !gone.includes(k)));
    };
    window.addEventListener('canopy:close-tabs', h);
    return () => window.removeEventListener('canopy:close-tabs', h);
  }, [pushRoute]);
  // A chat deleted in the sidebar closes its tab and leaves the palette.
  const [deleted, setDeleted] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem('canopy.deleted') ?? '[]') as string[]); } catch { return new Set(); }
  });
  useEffect(() => {
    const onDeleted = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      setDeleted((d) => new Set(d).add(key));
      // The sidebar sends the row key; a chat started here has its tab under live:<id>.
      const tab = openTabFor(tabKeysRef.current, key, lives, state.sessions);
      if (tab) closeTab(tab);
    };
    window.addEventListener('canopy:deleted', onDeleted);
    return () => window.removeEventListener('canopy:deleted', onDeleted);
  }, [closeTab, lives, state.sessions]);
  const paletteSessions = useMemo(() => Object.fromEntries(Object.entries(state.sessions).filter(([k]) => !deleted.has(k))), [state.sessions, deleted]);
  // While Follow workers holds the screen, the Canopy toggle leaves it instead.
  const leaveFollowRef = useRef<(() => void) | null>(null);
  const togglePanel = useCallback(() => leaveFollowRef.current ? leaveFollowRef.current() : (narrowRef.current ? setSheetWanted : setPanelOpen)((o) => !o), []);
  const openNewChat = useCallback(() => { closeBoard(); closeInbox(); closeAutomations(); closeBreeze(); closeForest(); closeCanopy(); setNewChatPage({}); }, []);
  const openSettings = useCallback(() => {
    setPalette(false);
    setSettingsOpen(true);
    pushRoute({ settingsOpen: true });
  }, [pushRoute]);
  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    pushRoute({ settingsOpen: false, settingsSection: null });
  }, [pushRoute]);
  const closePalette = useCallback(() => setPalette(false), []);
  useEffect(() => { // board lane: pages ask for a settings section with canopy:open-settings
    const h = (e: Event) => { const id = (e as CustomEvent<string>).detail; setSettingsOpen(true); setSettingsSection(id); pushRoute({ settingsOpen: true, settingsSection: id }); };
    window.addEventListener('canopy:open-settings', h);
    return () => window.removeEventListener('canopy:open-settings', h);
  }, [pushRoute]);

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
      // The shell in the terminal needs Ctrl+W (delete word) and Ctrl+Tab.
      if ((e.target as Element | null)?.closest?.('.term-panel')) return;
      const tabs = tabKeysRef.current;
      const cur = activeRef.current;
      if (e.key === 'Tab' && tabs.length === 0) return;
      if ((e.key === 'w' || e.key === 'W') && chatShownRef.current) {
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
        setNewChatPage(null);
        setActive(next);
        pushRoute({ active: next, settingsOpen: false, settingsSection: null });
      }
    };
    window.addEventListener('keydown', onKey, true);
    // The Mac app menu sends Close Tab and Settings here, so Cmd+W never closes the window.
    const onMenu = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id === 'close-tab' && chatShownRef.current) closeTab(activeRef.current);
      if (id === 'settings') openSettings();
    };
    window.addEventListener('canopy:menu', onMenu);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('canopy:menu', onMenu); };
  }, [closeTab, pushRoute, openSettings]);

  const clock = MOCK || !live ? t : Math.max(wall, dataAt);
  const session = home ? null : state.sessions[rowKeyOf(active, lives, state.sessions)] ?? null;
  const chatRoute = (!home || !!linkChat) && !newChat && !board.open && !inbox.open && !autoOpen && !breezeOpen && !forestOpen && !canopyId && !settingsOpen;
  chatShownRef.current = chatRoute && !home;
  const narrow = shellGeometry(layout, vw, true, listDrawerOpen).panelOverlay;
  narrowRef.current = narrow;
  const [following, leaveFollow] = useFollowWorkers(chatRoute && !!settings.followWorkers && vw >= BP_LIST, workingWorkerIds(session, clock), active);
  leaveFollowRef.current = following ? leaveFollow : null;
  const showPanel = chatRoute && (following || (narrow ? sheetWanted : panelOpen));
  const closePanel = () => (following ? leaveFollow() : narrow ? setSheetWanted(false) : setPanelOpen(false));
  useEffect(() => {
    if (!chatRoute || !narrow) setSheetWanted(false);
  }, [chatRoute, narrow]);
  const keys = resolveBindings(settings.bindings);
  const panelLabel = showPanel ? 'Hide Canopy panel' : 'Show Canopy panel';
  const navLabel = (phone ? phoneNav : layout.navOpen) ? 'Hide menu' : 'Show menu';
  const defaultModel = MODELS.find((m) => m.id === settings.sessions.model);
  const commands = [
    { id: 'new', label: 'New chat', keys: formatKeys(keys['session.new']), run: openNewChat },
    { id: 'home', label: 'Home', keys: formatKeys(keys['app.home']), run: goHome },
    { id: 'board', label: 'Open board', run: () => openBoard() }, // board lane
    { id: 'health', label: 'Open health', run: () => openSettingsSection('health') },
    { id: 'github', label: 'Open GitHub', run: () => openInbox('github') },
    { id: 'linear', label: 'Open Linear', run: () => openInbox('linear') },
    { id: 'automations', label: 'Open automations', run: openAutomations },
    { id: 'breeze', label: 'Open Breeze', run: openBreeze },
    { id: 'forest', label: 'Open Forest', run: openForest },
    { id: 'settings', label: 'Settings', keys: formatKeys(keys['app.settings']), run: openSettings },
    { id: 'panel', label: panelLabel, keys: formatKeys(keys['app.toggleCanopy']), run: togglePanel },
    { id: 'nav', label: navLabel, run: () => (phone ? setPhoneNav((o) => !o) : setLayout({ navOpen: !layout.navOpen, ...(layout.navOpen ? {} : { navPinned: vw < BP_NAV }) })) },
    ...(defaultModel ? [{ id: 'model-current', label: `Default model: ${defaultModel.label}`, status: true as const, run: () => {} }] : []),
    ...MODELS.filter((m) => m.id !== settings.sessions.model).map((m) => ({
      id: `model-${m.id}`,
      label: `Set default model to ${m.label}`,
      run: () => updateSettings({ sessions: { ...settings.sessions, model: m.id } }),
    })),
  ];

  const geom = shellGeometry(layout, vw, showPanel, listDrawerOpen, following);
  const { navW, panelOverlay } = geom;
  const panelGrid = panelOverlay || !showPanel ? '0px' : `${geom.panelW}px`;

  useEffect(() => {
    if (!geom.listDrawer) setListDrawerOpen(false);
  }, [geom.listDrawer]);

  // The overlay sheet is modal: the rest of the shell goes inert while it is open. Regions already inert stay as React set them.
  const shellRef = useRef<HTMLDivElement>(null);
  const sheetOpen = showPanel && panelOverlay;
  useLayoutEffect(() => {
    if (!sheetOpen || !shellRef.current) return;
    const rest = Array.from(shellRef.current.children).filter((el) => !el.matches('.aw-panel, .aw-panel-scrim') && !el.hasAttribute('inert'));
    rest.forEach((el) => el.setAttribute('inert', ''));
    return () => rest.forEach((el) => el.removeAttribute('inert'));
  }, [sheetOpen]);

  useEffect(() => {
    if (!listDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"],[aria-modal="true"]')) setListDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [listDrawerOpen]);

  useEffect(() => {
    const base = 'Canopy';
    let title = base;
    if (settingsOpen) title = `Settings - ${base}`;
    else if (board.open) title = `Board - ${base}`;
    else if (!home) {
      const key = rowKeyOf(active, lives, state.sessions);
      const row = mergeLive(state, lives, titles).find((r) => r.key === key);
      title = `${chatLabel(row, state.sessions[key]?.ask)} - ${base}`;
    } else if (inbox.open) title = `Inbox - ${base}`;
    else if (listFilter === 'archived') title = `Archived - ${base}`;
    else if (active === 'home') title = `Home - ${base}`;
    document.title = title;
  }, [active, home, listFilter, settingsOpen, state, lives, titles, board.open, inbox.open]);

  const newChatInitialHost = hostNames().includes(listFilter) ? listFilter : undefined;

  useEffect(() => setPhoneNav(false), [phone, active, newChat, board.open, inbox.open, autoOpen, breezeOpen, forestOpen, canopyId, projectFolder, settingsOpen]);
  // A pick in the drawer closes it even when it is the page already showing.
  useEffect(() => {
    if (!phoneNav) return;
    const onClick = (e: MouseEvent) => { if ((e.target as Element).closest?.('.aw-nav [data-nav], .aw-nav [data-chat]')) setPhoneNav(false); };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [phoneNav]);
  // Counted the way the sidebar's Needs you list counts: no script runs, no archived or deleted chats.
  const phoneWaiting = useMemo(() => (phone ? mergeLive(state, lives, titles)
    .filter((r) => r.status === 'waiting' && !r.headless && !r.archived && !archivedKeys[r.key] && !deletedKeys[r.key]).length : 0), [phone, state, lives, titles, archivedKeys, deletedKeys]);
  const phonePage: PhonePage = newChat ? 'new' : board.open ? 'board' : inbox.open ? 'inbox'
    : home && !autoOpen && !breezeOpen && !forestOpen && !canopyId && !projectFolder ? 'dashboard' : null;

  const centerMin = geom.follow ? FOLLOW_CHAT : centerColumnMin(vw);

  const shellCls = [
    'aw-app',
    dragging ? 'is-dragging' : '',
    geom.navRail ? 'is-nav-rail' : '',
    geom.listDrawer ? 'is-list-drawer' : '',
    listDrawerOpen ? 'is-list-drawer-open' : '',
    panelOverlay ? 'is-panel-overlay' : '',
    geom.follow ? 'is-follow' : '',
    sheetOpen ? 'is-panel-overlay-open' : '',
    phone ? 'is-phone' : '',
    phone && phoneNav ? 'is-phone-nav-open' : '',
    (showPanel && !panelOverlay) || sheetOpen ? 'has-panel-top' : '',
  ].filter(Boolean).join(' ');

  if (forceSetup || (machines.loaded && !machines.setupDone && !navigator.webdriver)) {
    return <Onboarding onDone={() => { setForceSetup(false); void machines.reload(); }} />;
  }

  return (
    <div className="aw-frame">
    <div
      ref={shellRef}
      className={shellCls}
      style={{
        gridTemplateColumns: `${navW}px minmax(${centerMin}px, 1fr) ${panelGrid}`,
        '--panel-w': `${geom.panelW}px`,
      } as React.CSSProperties}
    >
      <div className="aw-shell-field" aria-hidden><div className="dg-field" /></div>
      <Sidebar state={state} ready={ready} now={clock} activeKey={home ? null : active} home={home} settingsOpen={settingsOpen} onHome={goHome}
        onOpen={(key, justCreated) => { openChat(key, justCreated); if (geom.listDrawer) setListDrawerOpen(false); }}
        onNewChat={openNewChat} onSettings={openSettings}
        onSearch={() => setPalette(true)} searchKeys={formatKeys(keys['app.palette'])}
        listFilter={listFilter} onListFilter={changeListFilter} showArchived={!!settings.showArchivedInSidebar}
        navOpen={phone ? phoneNav : layout.navOpen} listOpen={!geom.listDrawer && layout.listOpen && !geom.follow} navRail={geom.navRail}
        navPinned={layout.navPinned}
        onPinNav={() => setLayout({ navPinned: !layout.navPinned })}
        listDrawer={geom.listDrawer} listDrawerOpen={listDrawerOpen}
        navCollapsed={phone ? false : layout.navCollapsed}
        onCollapseNav={() => (phone ? setPhoneNav(false) : setLayout(geom.navRail ? { navOpen: false } : { navCollapsed: true }))}
        onExpandNav={() => setLayout({ navCollapsed: false, navPinned: vw < BP_NAV })}
        onCloseDrawer={() => setListDrawerOpen(false)}
        footer={<StatusStrip connected={connected} clock={clock} />} />
      {phone && phoneNav && <button type="button" className="aw-drawer-scrim" aria-label="Close menu" onClick={() => setPhoneNav(false)} />}
      <div role="region" aria-label="Resize handles" className="contents">
      {geom.showNavSplitter && <Splitter left={navW} label="Resize menu" value={layout.nav} min={LIMITS.nav[0]} max={LIMITS.nav[1]} onChange={(v) => setLayout({ nav: v })} onDragging={setDragging} />}
      {geom.showPanelSplitter && <Splitter left={`calc(100% - ${geom.panelW}px)`} label="Resize Canopy panel" value={geom.panelW} min={LIMITS.panel[0]} max={LIMITS.panel[1]} grow={-1} onChange={(v) => setLayout({ panel: v })} onDragging={setDragging} />}
      </div>
      {listDrawerOpen && (
        <button type="button" className="aw-drawer-scrim" aria-label="Close chat list" onClick={() => setListDrawerOpen(false)} />
      )}
      {sheetOpen && (
        <button type="button" tabIndex={-1} className="aw-drawer-scrim aw-panel-scrim" aria-label="Close Canopy panel" onClick={closePanel} />
      )}
      <div className="aw-center">
        {!phone && <ReopenRail layout={layout} onChange={setLayout} geom={geom} />}
        {chatRoute && !phone && <Tabs active={active} tabKeys={tabKeys} state={state} lives={lives}
          onActivate={openChat}
          onClose={closeTab} onReorder={setTabKeys} onNewChat={openNewChat}
          showNewChat={false}
          listDrawer={geom.listDrawer}
          onOpenListDrawer={() => setListDrawerOpen(true)} />}
        <TerminalHost open={termOpen} onClose={() => setTermOpen(false)} cwd={session?.cwd ?? undefined}>
        <main id="main" tabIndex={-1} className="flex h-full min-h-0 flex-col outline-none">
          {newChat ? (
            <Suspense fallback={pageFallback}>
              <NewChatPage key={newChat.cwd ?? 'default'} initialCwd={newChat.cwd} initialPrompt={newChat.prompt} initialHost={newChatInitialHost} state={state}
                onStarted={(key) => { if (newChat.breeze) void linkItem(newChat.breeze.entry, newChat.breeze.item, { chat: key.replace(/^live:/, '') }); openChat(key, true); }} onCancel={() => { const back = newChat.breeze; setNewChatPage(null); if (back) openBreeze(); }} />
            </Suspense>
          ) : board.open ? (
            <Suspense fallback={pageFallback}>
              <Board state={state} now={clock} onOpenChat={openChat} />
            </Suspense>
          ) : inbox.open ? (
            <Suspense fallback={pageFallback}>
              <InboxPage tab={inbox.tab} onTab={openInbox} />
            </Suspense>
          ) : projectFolder ? (
            <ProjectPage key={projectFolder} folder={projectFolder} onOpenChat={openChat} />
          ) : canopyId ? (
            openCanopyRow && canopyList ? <CanopyView canopy={openCanopyRow} all={canopyList.canopies} /> : canopyList ? (
              <div className="aw-boot-home" role="status">
                <p className="text-[length:var(--fs-title)] text-text">This Canopy no longer exists.</p>
                <button type="button" className="mt-3 rounded-[var(--radius-s)] border border-border px-3 py-1.5 text-[13px] text-text hover:bg-hover" onClick={() => { closeCanopy(); goHome(); }}>Back to chats</button>
              </div>
            ) : pageFallback
          ) : forestOpen ? (
            <Suspense fallback={pageFallback}>
              <ForestPage />
            </Suspense>
          ) : breezeOpen ? (
            <Suspense fallback={pageFallback}>
              <BreezePage onOpenChat={openChat} onStartChat={(prompt, breeze) => { closeBreeze(); setNewChatPage({ prompt, breeze }); }} />
            </Suspense>
          ) : autoOpen ? (
            <Suspense fallback={pageFallback}>
              <AutomationsPage onOpenChat={openChat} />
            </Suspense>
          ) : home && linkChat ? chatFallback : home ? (
            <>
              {chatNotFound && (
                <p className="cg-glass-sm mx-auto mt-[var(--space-3)] w-fit rounded-[var(--r-card)] px-[var(--space-4)] py-[var(--space-2)] text-center text-[length:var(--fs-body)] text-text" role="status">
                  {chatNotFound.error ? <>Could not load this chat from the server. <button type="button" className="font-medium text-accent-text underline underline-offset-2" onClick={() => openChat(chatNotFound.key)}>Try again</button></> : 'Chat not found.'}
                </p>
              )}
              <Suspense fallback={pageFallback}>
                <Home state={state} events={events} range={range} t={t} live={live} now={clock}
                  onScrub={setT} onLive={goLive} onOpen={openChat} />
              </Suspense>
            </>
          ) : (
            <Chat session={session} sessionKey={active} state={state} live={live} active mascot={settings.mascot !== false}
              onOpenTree={showPanel ? undefined : togglePanel} canopyOpen={showPanel} onToggleCanopy={togglePanel} />
          )}
        </main>
        </TerminalHost>
        {phone ? (
          <PhoneBar page={phonePage} chatsOpen={phoneNav} waiting={phoneWaiting}
            onNewChat={openNewChat}
            onDashboard={goHome}
            onChats={() => setPhoneNav((o) => !o)}
            onInbox={() => { setNewChatPage(null); openInbox(); }}
            onBoard={() => { setNewChatPage(null); openBoard(); }} />
        ) : <StatusBar session={session} state={state} account={lives.find((s) => s.id === liveIdFromKey(active) || (!!session && s.host === session.host && s.claudeSessionId === session.session_id))?.account}
          mask={settings.providers?.maskEmails} termOpen={termOpen} onToggleTerminal={() => setTermOpen(o => !o)} />}
      </div>
      {chatRoute && <motion.div id="aw-canopy-panel" className="aw-panel" initial={false} inert={!showPanel}
        animate={{ width: showPanel ? geom.panelW : 0 }}
        transition={reduce || dragging || geom.follow ? { duration: 0 } : leafSpring}>
        <div className="aw-panel-inner">
          <RightPanel session={session} open={showPanel} modal={panelOverlay} follow={geom.follow} onClose={closePanel} />
        </div>
      </motion.div>}
      <KeyboardHelp bindings={settings.bindings} />
      <ContextMenuHost />
      {!MOCK && <ReconnectBanner connected={connected} />}
      {!MOCK && <Tour />}
      {!MOCK && <BudgetWatch state={state} />}
      {!MOCK && <AwayDigest state={state} live={live} />}
      <Palette open={palette} sessions={paletteSessions} titles={titles} deleted={deleted} onClose={closePalette} commands={commands}
        onPick={(key, agentId) => {
          setPalette(false);
          openChat(key);
          // Same as the board: the chat mounts first, then it scrolls to the worker's dispatch row.
          if (agentId) window.setTimeout(() => window.dispatchEvent(new CustomEvent('canopy:show-agent', { detail: { agentId, sessionKey: key } })), 300);
        }} />
      <Suspense fallback={null}>
        <Settings open={settingsOpen} onClose={closeSettings} settings={settings} onChange={updateSettings} state={state}
          section={settingsSection} onSection={(id) => { setSettingsSection(id); pushRoute({ settingsSection: id }); }} />
      </Suspense>
    </div>
    <UpdateBubbles />
    </div>
  );
}

function Desktop() {
  const desktop = inDesktopApp();
  useEffect(() => { document.documentElement.classList.toggle('has-titlebar', desktop);
    document.documentElement.classList.toggle('tb-mac', desktop && isMac());
  }, [desktop]);
  return <div className="aw-desktop">{desktop && <TitleBar />}<App /></div>;
}

(window as { __canopyStarted?: boolean }).__canopyStarted = true;
// Loaded last so a theme pack's token overrides win over the app's own CSS.
syncPackCss();
startPhoneLock();
createRoot(document.getElementById('root')!).render(<Desktop />);
