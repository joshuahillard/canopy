import { liveIdFromKey } from './api';
import type { LiveSessionInfo } from './api';
import type { State } from './shared';
import { mergeLive } from './sidebarRows';

export const NAV_KEY = 'canopy.nav';
export const PANEL_KEY = 'canopy.panel';
export const TABS_KEY = 'canopy.tabs';
export const FILTER_KEY = 'canopy.filter';

export type Route = {
  active: string;
  listFilter: string;
  settingsOpen: boolean;
  settingsSection: string | null;
};

export const readListFilter = (): string => {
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

export const parseRoute = (): Route => {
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
  if (route.listFilter === 'archived') p.set('view', 'archived');
  else if (route.listFilter !== 'all') {
    p.set('view', 'chats');
    p.set('project', route.listFilter);
  } else p.set('view', 'home');
  return p.toString();
};

export const syncUrl = (route: Route, push: boolean) => {
  const q = buildSearch(route);
  const url = q ? `?${q}` : location.pathname;
  if (url === location.search) return;
  if (push) history.pushState(null, '', url);
  else history.replaceState(null, '', url);
};

export const chatKnown = (key: string, state: State, lives: LiveSessionInfo[]): boolean => {
  if (key === 'home') return true;
  if (state.sessions[key]) return true;
  const liveId = liveIdFromKey(key);
  if (liveId && lives.some((s) => s.id === liveId)) return true;
  return mergeLive(state, lives).some((r) => r.key === key);
};

export const readTabs = (): string[] => {
  try {
    const raw = localStorage.getItem(TABS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string' && k !== 'home') : [];
  } catch {
    return [];
  }
};
