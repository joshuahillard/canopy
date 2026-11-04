import { useSyncExternalStore } from 'react';
import { closeBoard } from './board/route';
import { closeWorkItems } from './connectors/route';

/** Automations page open state. The URL is ?view=automations; Settings opens over it like it does over Health. */
const PAGE_URL = '?view=automations';
const read = (prev: boolean) => {
  const view = new URLSearchParams(location.search).get('view');
  return view === 'automations' || (view === 'settings' && prev);
};
let open = read(false);
const subs = new Set<() => void>();
const set = (next: boolean) => { open = next; subs.forEach((f) => f()); };

if (typeof window !== 'undefined') window.addEventListener('popstate', () => set(read(open)));

export function openAutomations() {
  closeBoard();
  closeWorkItems();
  if (location.search !== PAGE_URL) history.pushState(null, '', PAGE_URL);
  set(true);
}

/** Called by app navigation. The caller owns the URL. */
export function closeAutomations() {
  if (open) set(false);
}

/** After the app writes a settings-only URL change, put ?view=automations back while the page is open. */
export function keepAutomationsUrl() {
  if (open && location.search !== PAGE_URL) history.replaceState(null, '', PAGE_URL);
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useAutomationsRoute(): boolean {
  return useSyncExternalStore(subscribe, () => open);
}
