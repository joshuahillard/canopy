// First import: in team mode it routes fetch before any other module makes a request.
import { TEAM, closeAudit, useAuditRoute } from './team';
import { openTabFor } from './chatKeys';
import { startPhoneLock } from './phone/lock';
import { addTab, chatLabel, pruneTabs, rowKeyOf, tabsToClose } from './shell';
import type { CloseMode } from './shell';
import { STARRED_FILTER } from './qol/chatMarks';
import { useBuildReload } from './useBuildReload';
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { useListSettled, useLiveSessions, useTitles } from './useSession';
import { liveIdFromKey } from './api';
import { MODELS } from './models';
import { LIMITS, ReopenRail, Splitter, BP_NAV, BP_LIST, BP_PHONE, FOLLOW_CHAT, shellGeometry, useFollowWorkers, useLayout, usePageLayout, useViewportWidth, centerColumnMin } from './layout';
import { workingWorkerIds } from './FlowPanel';
import { resolveStatusSession } from './statusbar/resolveSession';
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
import { closeInfra, keepInfraUrl, openInfra, useInfraRoute } from './infra/route';
import { PhoneBar, type PhonePage } from './phone/PhoneBar';
import { mergeArchived, useArchivedKeys, useDeletedKeys } from './archive';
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
import {
  type Route,
  NAV_KEY,
  PANEL_KEY,
  TABS_KEY,
  parseRoute,
  syncUrl,
  chatKnown,
  readTabs,
  windowTitle,
} from './appRoute';
import { FILTER_KEY } from './sidebarRows';
import { TeamAudit } from './TeamAudit';
import { Home, NewChatPage, Settings, ForestPage, InfraPage, BreezePage, AutomationsPage, InboxPage, Board, pageFallback, chatFallback } from './appPages';

const MOCK = new URLSearchParams(location.search).get('mock') === '1';
// ?setup=1 forces setup; e2e browsers skip it otherwise so scratch servers are not blocked.
const FORCE_SETUP = new URLSearchParams(location.search).get('setup') === '1';

const LOCAL_ONLY = new Set(['board', 'health', 'github', 'linear', 'automations', 'breeze', 'forest', 'infra', 'panel']);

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
  const listSettled = useListSettled();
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
  const auditOpen = useAuditRoute();
  const forestOpen = useForestRoute();
  const infraOpen = useInfraRoute();
  const canopyId = useCanopyRoute();
  const [canopyList] = useCanopies();
  const projectFolder = useProjectRoute();
  const openCanopyRow = canopyId && !projectFolder ? canopyList?.canopies.find((c) => c.id === canopyId) ?? null : null;
  useEffect(() => { if (board.open || inbox.open || autoOpen || breezeOpen || forestOpen || infraOpen) closeCanopy(); }, [board.open, inbox.open, autoOpen, breezeOpen, forestOpen, infraOpen]);
  const [layout, setLayout] = usePageLayout(savedLayout, setSavedLayout, board.open || inbox.open || !!autoOpen || breezeOpen || forestOpen || infraOpen); // Settings is an overlay, not a page
  useEffect(() => { if (board.open || inbox.open) closeAutomations(); }, [board.open, inbox.open]);
  useEffect(() => { if (board.open || inbox.open || autoOpen || canopyId) closeBreeze(); }, [board.open, inbox.open, autoOpen, canopyId]);
  useEffect(() => { if (board.open || inbox.open || autoOpen || breezeOpen || infraOpen || canopyId) closeForest(); }, [board.open, inbox.open, autoOpen, breezeOpen, infraOpen, canopyId]);
  useEffect(() => { if (board.open || inbox.open || autoOpen || breezeOpen || forestOpen || canopyId) closeInfra(); }, [board.open, inbox.open, autoOpen, breezeOpen, forestOpen, canopyId]);
  // A page opened from the nav replaces the new-chat screen; it is the default on a bare load and otherwise wins over pages.
  useEffect(() => { if (board.open || inbox.open || autoOpen || breezeOpen || forestOpen || infraOpen || canopyId || auditOpen) setNewChatPage(null); }, [board.open, inbox.open, autoOpen, breezeOpen, forestOpen, infraOpen, canopyId, auditOpen]);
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
    if (TEAM && !listSettled) return; // the team has no saved events to fall back on; wait for the session list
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
  }, [state, lives, linkSettled, ready, listSettled]);
  useEffect(() => { void fetchEvents(); }, [fetchEvents]);
  useEffect(() => applyAppearance(settings), [settings]);
  // The active theme's colors are cached at apply time; reload them so an edited theme file takes effect on launch.
  // A theme this install no longer has goes back to the default.
  useEffect(() => {
    void call<{ themes: { id: string; theme: Theme; pack?: boolean }[] }>('/api/themes').then((r) => {
      if (!r.data) return;
      const id = activeTheme()?.id;
      const t = r.data.themes.find((x) => x.id === id);
      if (t) setActiveTheme(t);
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
    if (patch.active !== undefined || patch.listFilter !== undefined) { closeBoard(); closeInbox(); closeAutomations(); closeBreeze(); closeForest(); closeInfra(); closeCanopy(); closeAudit(); } // board lane
    const next: Route = { ...routeRef.current, ...patch };
    routeRef.current = next;
    syncUrl(next, true);
    if (!next.settingsOpen) { keepBoardUrl(); keepInboxUrl(); keepAutomationsUrl(); keepBreezeUrl(); keepForestUrl(); keepInfraUrl(); keepCanopyUrl(); } // board lane
  }, []);

  const home = active === 'home';
  const notFound = chatNotFound && (
                <p className="cg-glass-sm mx-auto mt-[var(--space-3)] w-fit rounded-[var(--r-card)] px-[var(--space-4)] py-[var(--space-2)] text-center text-[length:var(--fs-body)] text-text" role="status">
                  {chatNotFound.error ? <>Could not load this chat from the server. <button type="button" className="font-medium text-accent-text underline underline-offset-2" onClick={() => openChat(chatNotFound.key)}>Try again</button></> : 'Chat not found.'}
                </p>
              );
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
  const openNewChat = useCallback(() => { closeBoard(); closeInbox(); closeAutomations(); closeBreeze(); closeForest(); closeInfra(); closeCanopy(); closeAudit(); setNewChatPage({}); }, []);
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
  useEffect(() => { // the automation sign-in callout closes Settings before it opens the failed runs
    window.addEventListener('canopy:close-settings', closeSettings);
    return () => window.removeEventListener('canopy:close-settings', closeSettings);
  }, [closeSettings]);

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
      // Close is Cmd+W on a Mac, where Ctrl+W deletes a word in text fields; switching is Ctrl+Tab everywhere.
      const close = (e.key === 'w' || e.key === 'W') && (isMac() ? e.metaKey : e.ctrlKey);
      if (!close && !(e.key === 'Tab' && e.ctrlKey)) return;
      if (document.querySelector('[role="dialog"],[aria-modal="true"]')) return;
      // The shell in the terminal needs Ctrl+W (delete word) and Ctrl+Tab.
      if ((e.target as Element | null)?.closest?.('.term-panel')) return;
      const tabs = tabKeysRef.current;
      const cur = activeRef.current;
      if (e.key === 'Tab' && tabs.length === 0) return;
      if (close && chatShownRef.current) {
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
  const chatKey = home ? linkChat : active;
  const session = useMemo(() => {
    if (!chatKey) return null;
    const rowKey = rowKeyOf(chatKey, lives, state.sessions);
    const row = state.sessions[rowKey] ?? null;
    const resolved = resolveStatusSession(state, lives, row, chatKey);
    if (resolved) return state.sessions[resolved.key] ?? resolved;
    const id = liveIdFromKey(chatKey);
    const info = id ? lives.find((s) => s.id === id) : undefined;
    if (!info?.claudeSessionId) return null;
    return Object.values(state.sessions).find((s) => s.session_id === info.claudeSessionId && s.host === info.host) ?? null;
  }, [chatKey, state, lives]);
  const chatRoute = (!home || !!linkChat) && !newChat && !board.open && !inbox.open && !autoOpen && !breezeOpen && !forestOpen && !infraOpen && !canopyId && !auditOpen && !settingsOpen;
  chatShownRef.current = chatRoute && !home;
  const narrow = shellGeometry(layout, vw, true, listDrawerOpen).panelOverlay;
  narrowRef.current = narrow;
  const [following, leaveFollow] = useFollowWorkers(chatRoute && !!settings.followWorkers && vw >= BP_LIST, workingWorkerIds(session, clock), chatKey ?? active);
  leaveFollowRef.current = following ? leaveFollow : null;
  const showPanel = chatRoute && (following || (narrow ? sheetWanted : panelOpen));
  const closePanel = () => (following ? leaveFollow() : narrow ? setSheetWanted(false) : setPanelOpen(false));
  useEffect(() => {
    if (!chatRoute || !narrow) setSheetWanted(false);
  }, [chatRoute, narrow]);
  const keys = resolveBindings(settings.bindings);
  const panelLabel = showPanel ? 'Hide Canopy panel' : 'Show Canopy panel';
  const navLabel = (phone ? phoneNav : layout.navOpen) ? 'Hide menu panel' : 'Show menu panel';
  const defaultModel = MODELS.find((m) => m.id === settings.sessions.model);
  const commands = ([
    { id: 'new', label: 'New chat', keys: formatKeys(keys['session.new']), run: openNewChat },
    { id: 'home', label: 'Home', keys: formatKeys(keys['app.home']), run: goHome },
    { id: 'board', label: 'Open board', run: () => openBoard() }, // board lane
    { id: 'health', label: 'Open health', run: () => openSettingsSection('health') },
    { id: 'github', label: 'Open GitHub', run: () => openInbox('github') },
    { id: 'linear', label: 'Open Linear', run: () => openInbox('linear') },
    { id: 'automations', label: 'Open automations', run: openAutomations },
    { id: 'breeze', label: 'Open Breeze', run: openBreeze },
    { id: 'forest', label: 'Open Forest', run: openForest },
    { id: 'infra', label: 'Open Infrastructure', run: openInfra },
    { id: 'settings', label: 'Settings', keys: formatKeys(keys['app.settings']), run: openSettings },
    { id: 'panel', label: panelLabel, keys: formatKeys(keys['app.toggleCanopy']), run: togglePanel },
    { id: 'nav', label: navLabel, run: () => (phone ? setPhoneNav((o) => !o) : setLayout({ navOpen: !layout.navOpen, ...(layout.navOpen ? {} : { navPinned: vw < BP_NAV }) })) },
    ...(defaultModel ? [{ id: 'model-current', label: `Default model: ${defaultModel.label}`, status: true as const, run: () => {} }] : []),
    ...MODELS.filter((m) => m.id !== settings.sessions.model).map((m) => ({
      id: `model-${m.id}`,
      label: `Set default model to ${m.label}`,
      run: () => updateSettings({ sessions: { ...settings.sessions, model: m.id } }),
    })),
  ]).filter((c) => !TEAM || !LOCAL_ONLY.has(c.id));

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
    const key = rowKeyOf(active, lives, state.sessions);
    const row = home ? undefined : mergeLive(state, lives, titles).find((r) => r.key === key);
    const archivedHome = home && listFilter === 'archived' && !board.open && !inbox.open && !autoOpen && !breezeOpen && !forestOpen && !infraOpen && !canopyId && !auditOpen && !projectFolder && !newChat;
    document.title = windowTitle({ settingsOpen, boardOpen: board.open, inboxOpen: inbox.open, home, archived: archivedHome, automationsOpen: !!autoOpen, canopyName: openCanopyRow?.name, chatLabel: home ? '' : chatLabel(row, state.sessions[key]?.ask) });
  }, [active, home, listFilter, settingsOpen, state, lives, titles, board.open, inbox.open, autoOpen, breezeOpen, forestOpen, infraOpen, canopyId, auditOpen, projectFolder, newChat, openCanopyRow?.name]);

  const newChatInitialHost = hostNames().includes(listFilter) ? listFilter : undefined;

  useEffect(() => setPhoneNav(false), [phone, active, newChat, board.open, inbox.open, autoOpen, breezeOpen, forestOpen, infraOpen, canopyId, projectFolder, settingsOpen]);
  // A pick in the drawer closes it even when it is the page already showing.
  useEffect(() => {
    if (!phoneNav) return;
    const onClick = (e: MouseEvent) => { if ((e.target as Element).closest?.('.aw-nav [data-nav], .aw-nav [data-chat]')) setPhoneNav(false); };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [phoneNav]);
  // Counted the way the sidebar's Needs you list counts: no script runs, no archived or deleted chats.
  const phoneWaiting = useMemo(() => (phone ? mergeLive(state, lives, titles)
    .filter((r) => r.status === 'waiting' && !r.headless && !mergeArchived(r.key, r.archived, archivedKeys) && !deletedKeys[r.key]).length : 0), [phone, state, lives, titles, archivedKeys, deletedKeys]);
  const phonePage: PhonePage = newChat ? 'new' : board.open ? 'board' : inbox.open ? 'inbox'
    : home && !autoOpen && !breezeOpen && !forestOpen && !infraOpen && !canopyId && !projectFolder ? 'dashboard' : null;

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
          ) : infraOpen ? (
            <Suspense fallback={pageFallback}>
              <InfraPage />
            </Suspense>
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
          ) : auditOpen ? (
            <TeamAudit now={clock} />
          ) : home && linkChat ? chatFallback : home && TEAM ? (
            <>
              {notFound}
              <Suspense fallback={pageFallback}>
                <NewChatPage state={state} onStarted={(key) => openChat(key, true)} onCancel={() => {}} />
              </Suspense>
            </>
          ) : home ? (
            <>
              {notFound}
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
            onInbox={TEAM ? undefined : () => { setNewChatPage(null); openInbox(); }}
            onBoard={TEAM ? undefined : () => { setNewChatPage(null); openBoard(); }} />
        ) : !TEAM && <StatusBar active={active} session={session} state={state} account={lives.find((s) => s.id === liveIdFromKey(active) || (!!session && s.host === session.host && s.claudeSessionId === session.session_id))?.account}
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
