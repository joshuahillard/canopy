import { useEffect, useSyncExternalStore } from 'react';

/** Board page open state. The URL is ?view=board, plus &board=<vault path> when one board is picked.
 * `card` is a one-shot target (list and card index) whose detail drawer opens once the board loads; it is not in the URL.
 * `seq` counts openBoard calls, so the page can tell an in-app open from a page load or Back. */
export interface CardTarget { list: number; card: number; text: string }
interface BoardRoute { open: boolean; path: string | null; card: CardTarget | null; seq: number }

// Settings is an overlay, so Back into a settings entry keeps the board under it.
const read = (prev?: BoardRoute): BoardRoute => {
  const p = new URLSearchParams(location.search);
  const view = p.get('view');
  return { open: view === 'board' || (view === 'settings' && !!prev?.open), path: p.get('board') ?? prev?.path ?? null, card: null, seq: prev?.seq ?? 0 };
};
let route = read();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const url = () => `?view=board${route.path ? `&board=${encodeURIComponent(route.path)}` : ''}`;

if (typeof window !== 'undefined') window.addEventListener('popstate', () => { route = read(route); emit(); });

export function openBoard(path?: string | null, card: CardTarget | null = null) {
  route = { open: true, path: path === undefined ? route.path : path, card, seq: route.seq + 1 };
  if (location.search !== url()) history.pushState(null, '', url());
  emit();
}

/** Board calls this once it has opened the target card. */
export function clearCardTarget() {
  if (!route.card) return;
  route = { ...route, card: null };
  emit();
}

/** After the app writes a settings-only URL change, put ?view=board back while the board is open. */
export function keepBoardUrl() {
  if (route.open && location.search !== url()) history.replaceState(null, '', url());
}

/** Called by app navigation (open a chat, go home, change list filter). The caller owns the URL. */
export function closeBoard() {
  if (!route.open) return;
  route = { ...route, open: false };
  emit();
}

const subscribe = (f: () => void) => { subs.add(f); return () => subs.delete(f); };
export function useBoardRoute(): BoardRoute {
  return useSyncExternalStore(subscribe, () => route);
}

/** For App: keeps ?view=board in the URL after the app's first URL sync on load. */
export function useBoardPage(): BoardRoute {
  const r = useBoardRoute();
  useEffect(() => { if (route.open) history.replaceState(null, '', url()); }, []);
  return r;
}
