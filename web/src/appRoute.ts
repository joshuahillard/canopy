import { liveIdFromKey } from './api';
import type { LiveSessionInfo } from './api';
import type { State } from './shared';
import { FILTER_KEY, mergeLive } from './sidebarRows';

export const NAV_KEY = 'canopy.nav';
export const PANEL_KEY = 'canopy.panel';

export type PageId = 'home' | 'dashboard' | 'chat' | 'board' | 'inbox' | 'automations' | 'customers' | 'breeze' | 'forest' | 'infra' | 'cloud' | 'canopy' | 'project' | 'audit' | 'notfound';

export type Route = {
  active: string;
  dashboard: boolean;
  listFilter: string;
  settingsOpen: boolean;
  settingsSection: string | null;
};

export const readListFilter = (): string => {
  const p = new URLSearchParams(location.search);
  const view = p.get('view');
  if (view === 'home' || view === 'dashboard') return 'all';
  if (view === 'chats') {
    const project = p.get('project');
    if (project) return project;
  }
  const saved = localStorage.getItem(FILTER_KEY);
  return saved && saved !== 'inbox' && saved !== 'archived' ? saved : 'all';
};

export const parseRoute = (): Route => {
  const p = new URLSearchParams(location.search);
  const chat = p.get('chat');
  const view = p.get('view');
  const listFilter = readListFilter();
  if (view === 'settings' || view === 'health') {
    return { active: chat ?? 'home', dashboard: false, listFilter, settingsOpen: true, settingsSection: view === 'settings' ? p.get('section') : view };
  }
  if (view === 'archived') return { active: chat ?? 'home', dashboard: false, listFilter, settingsOpen: true, settingsSection: 'archive' };
  if (chat) return { active: chat, dashboard: false, listFilter, settingsOpen: false, settingsSection: null };
  const home = !view || view === 'home' || view === 'dashboard' || view === 'inbox' || view === 'chats';
  return { active: home ? 'home' : localStorage.getItem(NAV_KEY) || 'home', dashboard: view === 'dashboard', listFilter, settingsOpen: false, settingsSection: null };
};

export const buildSearch = (route: Route): string => {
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
  if (route.dashboard) p.set('view', 'dashboard');
  else if (route.listFilter !== 'all' && route.listFilter !== 'archived') {
    p.set('view', 'chats');
    p.set('project', route.listFilter);
  } else p.set('view', 'home');
  return p.toString();
};

// Every ?view= value a route module reads. Anything else is a bad link.
export const KNOWN_VIEWS = ['home', 'dashboard', 'chats', 'archived', 'settings', 'health', 'inbox', 'github', 'linear', 'board', 'automations', 'customers', 'breeze', 'forest', 'infra', 'cloud', 'canopy', 'audit'];
export const unknownView = (search: string) => {
  const view = new URLSearchParams(search).get('view');
  return view !== null && !KNOWN_VIEWS.includes(view);
};

// Pages such as Board, Inbox, Automations, Breeze, Forest and a Canopy keep their own ?view= URL.
const SHELL_VIEWS = [null, 'home', 'dashboard', 'archived', 'chats', 'settings', 'health'];
export const shellOwnsUrl = (search: string) => SHELL_VIEWS.includes(new URLSearchParams(search).get('view'));

export const syncUrl = (route: Route, push: boolean, state: unknown = null) => {
  if (!push && !shellOwnsUrl(location.search)) return;
  const q = buildSearch(route);
  const url = q ? `?${q}` : location.pathname;
  if (url === location.search) return;
  if (push) history.pushState(state, '', url);
  else history.replaceState(state, '', url);
};

export const chatKnown = (key: string, state: State, lives: LiveSessionInfo[]): boolean => {
  if (key === 'home') return true;
  if (state.sessions[key]) return true;
  const liveId = liveIdFromKey(key);
  if (liveId && lives.some((s) => s.id === liveId)) return true;
  return mergeLive(state, lives).some((r) => r.key === key);
};

const TITLES: Record<PageId, string | undefined> = {
  home: 'New chat', dashboard: 'Dashboard', chat: undefined, board: 'Board', inbox: 'Inbox', automations: 'Seasons', customers: 'Customers',
  breeze: 'Breeze', forest: 'Forest', infra: 'Infrastructure', cloud: 'Cloud agents', canopy: undefined, project: 'Project', audit: 'Audit', notfound: 'Not found',
};
export const windowTitle = (o: { page: PageId; settingsOpen: boolean; chatLabel?: string; canopyName?: string; projectName?: string }): string => {
  const name = o.settingsOpen ? 'Settings'
    : o.page === 'chat' ? o.chatLabel || 'Chat'
    : o.page === 'canopy' ? o.canopyName
    : o.page === 'project' ? o.projectName ?? TITLES.project
    : TITLES[o.page];
  return `${name} - Canopy`;
};
