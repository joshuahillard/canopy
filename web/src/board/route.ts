import { useEffect, useSyncExternalStore } from 'react';

/** Board page open state. The URL is ?view=board, plus &board=<vault path> when one board is picked.
 * `card` is a one-shot target (list and card index) whose detail drawer opens once the board loads; it is not in the URL.
 * `focus` is a one-shot request to focus the board heading after an in-app open of a new board; page loads and Back never set it. */
export interface CardTarget { list: number; card: number; text: string }
interface BoardRoute { open: boolean; path: string | null; card: CardTarget | null; focus: boolean }

// Settings is an overlay, so Back into a settings entry keeps the board under it.
const read = (prev?: BoardRoute): BoardRoute => {
  const p = new URLSearchParams(location.search);
  const view = p.get('view');
  const keep = view === 'settings' && !!prev?.open;
  return { open: view === 'board' || keep, path: p.get('board') ?? (keep ? prev!.path : null), card: null, focus: false };
};
let route = read();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const url = () => `?view=board${route.path ? `&board=${encodeURIComponent(route.path)}` : ''}`;

if (typeof window !== 'undefined') window.addEventListener('popstate', () => { route = read(route); emit(); });

export function openBoard(path?: string | null, card: CardTarget | null = null) {
  const to = path === undefined ? route.path : path;
  route = { open: true, path: to, card, focus: !card && (!route.open || to !== route.path) };
  if (location.search !== url()) history.pushState(null, '', url());
  emit();
}

/** Board calls this once it has opened the target card. */
export function clearCardTarget() {
  if (!route.card) return;
  route = { ...route, card: null };
  emit();
}

/** Board calls this once it has focused the heading. */
export function clearFocusRequest() {
  if (!route.focus) return;
  route = { ...route, focus: false };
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
