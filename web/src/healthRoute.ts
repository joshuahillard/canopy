import { useEffect, useSyncExternalStore } from 'react';
import { closeBoard } from './board/route';

/** Health page open state. The URL is ?view=health; Settings opens over it like it does over the board. */
const HEALTH_URL = '?view=health';
const read = (prev: boolean) => {
  const view = new URLSearchParams(location.search).get('view');
  return view === 'health' || (view === 'settings' && prev);
};
let open = read(false);
const subs = new Set<() => void>();
const set = (next: boolean) => { open = next; subs.forEach((f) => f()); };

if (typeof window !== 'undefined') window.addEventListener('popstate', () => set(read(open)));

export function openHealth() {
  closeBoard();
  if (location.search !== HEALTH_URL) history.pushState(null, '', HEALTH_URL);
  set(true);
}

/** Called by app navigation (open a chat, go home, change list filter, open the board). The caller owns the URL. */
export function closeHealth() {
  if (open) set(false);
}

/** After the app writes a settings-only URL change, put ?view=health back while the page is open. */
export function keepHealthUrl() {
  if (open && location.search !== HEALTH_URL) history.replaceState(null, '', HEALTH_URL);
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useHealthRoute(): boolean {
  return useSyncExternalStore(subscribe, () => open);
}

/** For App: keeps ?view=health in the URL after the app's first URL sync on load. */
export function useHealthPage(): boolean {
  const r = useHealthRoute();
  useEffect(() => { if (open) history.replaceState(null, '', HEALTH_URL); }, []);
  return r;
}
