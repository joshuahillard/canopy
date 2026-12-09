import { useEffect, useSyncExternalStore } from 'react';
import { closeBoard } from '../board/route.ts';
import { notifVariant } from '../notify/variant.ts';
import { connectorStore, inboxConnectors, loadConnectors } from '../connectors/api.ts';

export type InboxTab = string;
interface InboxRoute { open: boolean; tab: InboxTab }

// A connector tab in the URL counts once the connector list has loaded; until then it falls back to the previous tab.
const isTab = (v: string | null): v is InboxTab => (v === 'attention' && notifVariant() === 'a') || v === 'github' || v === 'linear' || !!inboxConnectors(connectorStore().list).find((c) => c.id === v);

export function legacyInboxTab(search: string): InboxTab | null {
  const p = new URLSearchParams(search);
  const view = p.get('view');
  if (view === 'linear' || view === 'github') return view;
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

const urlFor = (tab: InboxTab) => `?view=inbox&tab=${tab}${notifVariant() ? `&notif=${notifVariant()}` : ''}`;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

let route: InboxRoute = { open: false, tab: 'github' };
let nav = 0; // bumps on every navigation so a late tab resolution can tell it is stale
if (typeof window !== 'undefined') {
  const legacy = legacyInboxTab(location.search);
  if (legacy) history.replaceState(null, '', urlFor(legacy));
}
route = readInboxRoute(location.search, route);
// A connector tab from the URL resolves once the connector list arrives.
function resolveTab() {
  const want = new URLSearchParams(location.search).get('tab');
  const at = nav;
  if (want && !isTab(want)) void loadConnectors().then(() => { if (at === nav && route.open && isTab(want)) { route = { ...route, tab: want }; keepInboxUrl(); emit(); } }, () => {});
}
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => { nav++; route = readInboxRoute(location.search, route); resolveTab(); emit(); });
  resolveTab();
}

export function openInbox(tab: InboxTab = route.tab) {
  closeBoard();
  nav++;
  if (location.search !== urlFor(tab)) history.pushState(null, '', urlFor(tab));
  route = { open: true, tab };
  emit();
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
