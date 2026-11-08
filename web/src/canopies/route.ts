import { useSyncExternalStore } from 'react';
import { closeBoard } from '../board/route';
import { closeInbox } from '../inbox/route';
import { closeAutomations } from '../automationsRoute';

/** Canopy view open state. The URL is ?view=canopy&id=<canopy id>; Settings opens over it like it does over Board. */
type CanopyMode = 'chat' | 'automations';
interface CanopyRoute { id: string | null; mode: CanopyMode; project?: boolean }
const read = (prev: CanopyRoute): CanopyRoute => {
  const p = new URLSearchParams(location.search);
  const view = p.get('view');
  if (view === 'canopy' && p.get('project')) return { id: p.get('project'), mode: 'chat', project: true };
  if (view === 'canopy') return { id: p.get('id'), mode: p.get('mode') === 'automations' ? 'automations' : 'chat' };
  return view === 'settings' ? prev : { id: null, mode: 'chat' };
};
let route: CanopyRoute = typeof window === 'undefined' ? { id: null, mode: 'chat' } : read({ id: null, mode: 'chat' });
const subs = new Set<() => void>();
const set = (next: CanopyRoute) => { route = next; subs.forEach((f) => f()); };
const url = () => route.project ? `?view=canopy&project=${encodeURIComponent(route.id ?? '')}` : `?view=canopy&id=${encodeURIComponent(route.id ?? '')}${route.mode === 'automations' ? '&mode=automations' : ''}`;

if (typeof window !== 'undefined') window.addEventListener('popstate', () => set(read(route)));

export function openCanopy(id: string, mode: CanopyMode = 'chat', replace = false) {
  closeBoard(); closeInbox(); closeAutomations();
  route = { id, mode };
  if (location.search !== url()) history[replace ? 'replaceState' : 'pushState'](null, '', url());
  set(route);
}

/** A sidebar project's page: the same view, keyed by the project folder instead of a Canopy id. */
export function openProjectPage(folder: string) {
  closeBoard(); closeInbox(); closeAutomations();
  route = { id: folder, mode: 'chat', project: true };
  if (location.search !== url()) history.pushState(null, '', url());
  set(route);
}

export function setCanopyMode(mode: CanopyMode) {
  if (!route.id || route.project || route.mode === mode) return;
  route = { ...route, mode };
  history.replaceState(null, '', url());
  set(route);
}

/** Called by app navigation. The caller owns the URL. */
export function closeCanopy() {
  if (route.id) set({ id: null, mode: 'chat' });
}

/** After the app writes a settings-only URL change, put ?view=canopy back while the view is open. */
export function keepCanopyUrl() {
  if (route.id && location.search !== url()) history.replaceState(null, '', url());
}

/** The open Canopy's id, read at call time. */
export const currentCanopyId = () => route.id;

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useCanopyRoute = (): string | null => useSyncExternalStore(subscribe, () => route.id, () => null);
/** The open project page's folder, or null. */
export const useProjectRoute = (): string | null => useSyncExternalStore(subscribe, () => (route.project ? route.id : null), () => null);
export const useCanopyMode = (): CanopyMode => useSyncExternalStore(subscribe, () => route.mode, () => 'chat');
