import { useEffect, useSyncExternalStore } from 'react';
import { closeBoard } from '../board/route';

/** Work items page open state. The URL is ?view=linear; Settings opens over it. GitHub lives in Settings. */
type WorkItemsId = 'github' | 'linear';
export const openSettingsSection = (detail: 'github' | 'health') => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail }));
const url = (id: string) => `?view=${id}`;
const read = (prev: string | null): string | null => {
  const view = new URLSearchParams(location.search).get('view');
  return view === 'linear' ? view : view === 'settings' ? prev : null;
};
let open = read(null);
const subs = new Set<() => void>();
const set = (next: string | null) => { open = next; subs.forEach((f) => f()); };

if (typeof window !== 'undefined') window.addEventListener('popstate', () => set(read(open)));

export function openWorkItems(id: WorkItemsId) {
  if (id === 'github') return openSettingsSection('github');
  closeBoard();
  if (location.search !== url(id)) history.pushState(null, '', url(id));
  set(id);
}

/** An item to select when the page for its provider shows. Set by the sidebar inbox, taken by the page. */
let pending: string | null = null;
export function openWorkItem(id: WorkItemsId, key: string) {
  pending = key;
  openWorkItems(id);
  window.dispatchEvent(new CustomEvent('canopy:work-item'));
}
export function takePendingWorkItem(): string | null {
  const key = pending;
  pending = null;
  return key;
}

/** Called by app navigation. The caller owns the URL. */
export function closeWorkItems() {
  if (open) set(null);
}

/** After the app writes a settings-only URL change, put ?view back while the page is open. */
export function keepWorkItemsUrl() {
  if (open && location.search !== url(open)) history.replaceState(null, '', url(open));
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useWorkItemsRoute(): string | null {
  return useSyncExternalStore(subscribe, () => open);
}

/** For App: keeps ?view in the URL after the app's first URL sync on load. */
export function useWorkItemsPage(): string | null {
  const r = useWorkItemsRoute();
  useEffect(() => { if (open) history.replaceState(null, '', url(open)); }, []);
  return r;
}
