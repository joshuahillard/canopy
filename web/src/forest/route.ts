import { useSyncExternalStore } from 'react';
import { closeBoard } from '../board/route';
import { closeInbox } from '../inbox/route';
import { closeAutomations } from '../automationsRoute';
import { closeBreeze } from '../breeze/route';
import { closeCanopy } from '../canopies/route';

/** Forest page open state. The URL is ?view=forest; Settings opens over it. */
const PAGE_URL = '?view=forest';
const read = (prev: boolean) => {
  const view = new URLSearchParams(location.search).get('view');
  return view === 'forest' || (view === 'settings' && prev);
};
let open = typeof window !== 'undefined' && read(false);
const subs = new Set<() => void>();
const set = (next: boolean) => { open = next; subs.forEach((f) => f()); };
if (typeof window !== 'undefined') window.addEventListener('popstate', () => set(read(open)));

export function openForest() {
  closeBoard(); closeInbox(); closeAutomations(); closeBreeze(); closeCanopy();
  if (new URLSearchParams(location.search).get('view') !== 'forest') history.pushState(null, '', PAGE_URL);
  set(true);
}
/** Called by app navigation. The caller owns the URL. */
export function closeForest() { if (open) set(false); }
/** After a settings-only URL change, put ?view=forest back while the page is open. */
export function keepForestUrl() { if (open && new URLSearchParams(location.search).get('view') !== 'forest') history.replaceState(null, '', PAGE_URL); }

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useForestRoute = () => useSyncExternalStore(subscribe, () => open);
