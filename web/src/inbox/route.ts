import { useEffect, useSyncExternalStore } from 'react';
import { closeBoard } from '../board/route.ts';

/** Inbox page open state. The URL is ?view=inbox&tab=github|linear; Settings opens over it. */
export type InboxTab = 'github' | 'linear';
interface InboxRoute { open: boolean; tab: InboxTab }

const isTab = (v: string | null): v is InboxTab => v === 'github' || v === 'linear';
const url = (tab: InboxTab) => `?view=inbox&tab=${tab}`;

/** Old links: ?view=linear, ?view=github and ?view=settings&section=github now open the Inbox. */
export function legacyInboxTab(search: string): InboxTab | null {
  const p = new URLSearchParams(search);
  const view = p.get('view');
  if (view === 'linear' || view === 'github') return view;
  return view === 'settings' && p.get('section') === 'github' ? 'github' : null;
}

/** Settings is an overlay, so Back into a settings entry keeps the Inbox under it. */
export function readInboxRoute(search: string, prev: InboxRoute): InboxRoute {
  const p = new URLSearchParams(search);
  const legacy = legacyInboxTab(search);
  const tab = legacy ?? (isTab(p.get('tab')) ? (p.get('tab') as InboxTab) : prev.tab);
  return { open: legacy !== null || p.get('view') === 'inbox' || (p.get('view') === 'settings' && prev.open), tab };
}

if (typeof window !== 'undefined') {
  const legacy = legacyInboxTab(location.search);
  if (legacy) history.replaceState(null, '', url(legacy));
}
let route = readInboxRoute(location.search, { open: false, tab: 'github' });
const subs = new Set<() => void>();
const set = (next: InboxRoute) => { route = next; subs.forEach((f) => f()); };

if (typeof window !== 'undefined') window.addEventListener('popstate', () => set(readInboxRoute(location.search, route)));

export function openInbox(tab: InboxTab = route.tab) {
  closeBoard();
  if (location.search !== url(tab)) history.pushState(null, '', url(tab));
  set({ open: true, tab });
}

/** An item to select when the Inbox shows. Set by openWorkItem, taken by the page. */
let pending: string | null = null;
export function openWorkItem(provider: InboxTab, key: string) {
  pending = key;
  openInbox(provider);
  window.dispatchEvent(new CustomEvent('canopy:work-item'));
}
export function takePendingWorkItem(): string | null {
  const key = pending;
  pending = null;
  return key;
}

/** Called by app navigation. The caller owns the URL. */
export function closeInbox() {
  if (route.open) set({ ...route, open: false });
}

/** After the app writes a settings-only URL change, put ?view=inbox back while the page is open. */
export function keepInboxUrl() {
  if (route.open && location.search !== url(route.tab)) history.replaceState(null, '', url(route.tab));
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useInboxRoute(): InboxRoute {
  return useSyncExternalStore(subscribe, () => route);
}

/** For App: keeps ?view=inbox in the URL after the app's first URL sync on load. */
export function useInboxPage(): InboxRoute {
  const r = useInboxRoute();
  useEffect(() => { if (route.open) history.replaceState(null, '', url(route.tab)); }, []);
  return r;
}
