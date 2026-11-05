import { useSyncExternalStore } from 'react';
import { closeBoard } from '../board/route';
import { closeInbox } from '../inbox/route';
import { closeAutomations } from '../automationsRoute';

/** Canopy view open state. The URL is ?view=canopy&id=<canopy id>; Settings opens over it like it does over Board. */
interface CanopyRoute { id: string | null }
const read = (prev: CanopyRoute): CanopyRoute => {
  const p = new URLSearchParams(location.search);
  const view = p.get('view');
  if (view === 'canopy') return { id: p.get('id') };
  return { id: view === 'settings' ? prev.id : null };
};
let route: CanopyRoute = typeof window === 'undefined' ? { id: null } : read({ id: null });
const subs = new Set<() => void>();
const set = (next: CanopyRoute) => { route = next; subs.forEach((f) => f()); };
const url = () => `?view=canopy&id=${encodeURIComponent(route.id ?? '')}`;

if (typeof window !== 'undefined') window.addEventListener('popstate', () => set(read(route)));

export function openCanopy(id: string) {
  closeBoard(); closeInbox(); closeAutomations();
  route = { id };
  if (location.search !== url()) history.pushState(null, '', url());
  set(route);
}

/** Called by app navigation. The caller owns the URL. */
export function closeCanopy() {
  if (route.id) set({ id: null });
}

/** After the app writes a settings-only URL change, put ?view=canopy back while the view is open. */
export function keepCanopyUrl() {
  if (route.id && location.search !== url()) history.replaceState(null, '', url());
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useCanopyRoute = (): string | null => useSyncExternalStore(subscribe, () => route.id, () => null);
