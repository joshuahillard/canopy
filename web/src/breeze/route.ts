import { useSyncExternalStore } from 'react';
import { closeBoard } from '../board/route';
import { closeInbox } from '../inbox/route';
import { closeAutomations } from '../automationsRoute';
import { closeCanopy } from '../canopies/route';

/** Breeze page open state. The URL is ?view=breeze; Settings opens over it. */
const PAGE_URL = '?view=breeze';
/** Layout under review, read at boot before the app rewrites the URL. Removed once Josh picks one. */
export const LAYOUT = typeof window !== 'undefined' && new URLSearchParams(location.search).get('bz') === 'stream' ? 'stream' : 'studio';
const read = (prev: boolean) => {
  const view = new URLSearchParams(location.search).get('view');
  return view === 'breeze' || (view === 'settings' && prev);
};
let open = typeof window !== 'undefined' && read(false);
const subs = new Set<() => void>();
const set = (next: boolean) => { open = next; subs.forEach((f) => f()); };
if (typeof window !== 'undefined') window.addEventListener('popstate', () => set(read(open)));

export function openBreeze() {
  closeBoard(); closeInbox(); closeAutomations(); closeCanopy();
  if (new URLSearchParams(location.search).get('view') !== 'breeze') history.pushState(null, '', PAGE_URL);
  set(true);
}
/** Called by app navigation. The caller owns the URL. */
export function closeBreeze() { if (open) set(false); }
/** After a settings-only URL change, put ?view=breeze back while the page is open. */
export function keepBreezeUrl() { if (open && new URLSearchParams(location.search).get('view') !== 'breeze') history.replaceState(null, '', PAGE_URL); }

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useBreezeRoute = () => useSyncExternalStore(subscribe, () => open);
