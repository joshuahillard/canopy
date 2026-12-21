import { useSyncExternalStore } from 'react';
import { closeBoard } from '../board/route';
import { closeInbox } from '../inbox/route';
import { closeAutomations } from '../automationsRoute';
import { closeBreeze } from '../breeze/route';
import { closeCanopy } from '../canopies/route';
import { closeForest } from '../forest/route';
import { closeCustomers } from '../customers/route';

/** Cloud agents page URL state. The URL is ?view=cloud, no other params. Settings opens over the page. */
const read = (prev: boolean) => {
  const view = new URLSearchParams(location.search).get('view');
  return view === 'cloud' || (view === 'settings' && prev);
};
let open = typeof window !== 'undefined' && read(false);
const subs = new Set<() => void>();
const set = (next: boolean) => { open = next; subs.forEach((f) => f()); };
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => set(read(open)));
  window.addEventListener('canopy:new-chat', () => set(false));
}

export function openCloud() {
  closeBoard(); closeInbox(); closeAutomations(); closeBreeze(); closeCanopy(); closeForest(); closeCustomers();
  if (new URLSearchParams(location.search).get('view') !== 'cloud') history.pushState(null, '', '?view=cloud');
  set(true);
}
/** Called by app navigation. The caller owns the URL. */
export function closeCloud() { if (open) set(false); }
/** After a settings-only URL change, put ?view=cloud back while the page is open. */
export function keepCloudUrl() { if (open && new URLSearchParams(location.search).get('view') !== 'cloud') history.replaceState(null, '', '?view=cloud'); }

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useCloudRoute = () => useSyncExternalStore(subscribe, () => open);
