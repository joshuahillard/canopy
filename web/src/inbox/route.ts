import { useEffect, useSyncExternalStore } from 'react';
import { closeBoard } from '../board/route.ts';

export type InboxTab = 'github' | 'linear';
interface InboxRoute { open: boolean; tab: InboxTab }

const isTab = (v: string | null): v is InboxTab => v === 'github' || v === 'linear';

export function legacyInboxTab(search: string): InboxTab | null {
  const p = new URLSearchParams(search);
  const view = p.get('view');
  if (view === 'linear' || view === 'github') return view;
  if (view === 'settings' && p.get('section') === 'github') return 'github';
  return null;
}

export function readInboxRoute(search: string, prev: InboxRoute): InboxRoute {
  const p = new URLSearchParams(search);
  const legacy = legacyInboxTab(search);
  const param = p.get('tab');
  const tab = legacy ?? (isTab(param) ? param : prev.tab);
  const view = p.get('view');
  return { open: !!legacy || view === 'inbox' || (view === 'settings' && prev.open), tab };
}

const urlFor = (tab: InboxTab) => `?view=inbox&tab=${tab}`;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

let route: InboxRoute = { open: false, tab: 'github' };
if (typeof window !== 'undefined') {
  const legacy = legacyInboxTab(location.search);
  if (legacy) history.replaceState(null, '', urlFor(legacy));
}
route = readInboxRoute(location.search, route);
if (typeof window !== 'undefined') window.addEventListener('popstate', () => { route = readInboxRoute(location.search, route); emit(); });

export function openInbox(tab: InboxTab = route.tab) {
  closeBoard();
  if (location.search !== urlFor(tab)) history.pushState(null, '', urlFor(tab));
  route = { open: true, tab };
  emit();
}

let pending: string | null = null;
export function openWorkItem(provider: InboxTab, key: string) {
  pending = key;
  openInbox(provider);
  window.dispatchEvent(new CustomEvent('canopy:work-item'));
}
export function takePendingWorkItem(): string | null {
  const k = pending;
  pending = null;
  return k;
}

export function closeInbox() {
  if (!route.open) return;
  route = { ...route, open: false };
  emit();
}

export function keepInboxUrl() {
  if (route.open && location.search !== urlFor(route.tab)) history.replaceState(null, '', urlFor(route.tab));
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useInboxRoute = () => useSyncExternalStore(subscribe, () => route);

export function useInboxPage() {
  const r = useInboxRoute();
  useEffect(() => { keepInboxUrl(); }, []);
  return r;
}
