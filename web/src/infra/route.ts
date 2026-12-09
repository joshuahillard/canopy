import { useSyncExternalStore } from 'react';
import { closeBoard } from '../board/route';
import { closeInbox } from '../inbox/route';
import { closeAutomations } from '../automationsRoute';
import { closeBreeze } from '../breeze/route';
import { closeCanopy } from '../canopies/route';
import { closeForest } from '../forest/route';

/** Infrastructure page open state. The URL is ?view=infra, plus &tab=graph; Settings opens over it. */
export type InfraTab = 'systems' | 'graph';
type View = { tab: InfraTab };

const urlFor = (v: View) => `?view=infra${v.tab === 'graph' ? '&tab=graph' : ''}`;
const readView = (): View => ({ tab: new URLSearchParams(location.search).get('tab') === 'graph' ? 'graph' : 'systems' });
const read = (prev: boolean) => {
  const view = new URLSearchParams(location.search).get('view');
  return view === 'infra' || (view === 'settings' && prev);
};
let open = typeof window !== 'undefined' && read(false);
let view: View = typeof window !== 'undefined' ? readView() : { tab: 'systems' };
const subs = new Set<() => void>();
const set = (next: boolean) => { open = next; subs.forEach((f) => f()); };
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (new URLSearchParams(location.search).get('view') === 'infra') view = readView();
    set(read(open));
  });
}

export function openInfra() {
  closeBoard(); closeInbox(); closeAutomations(); closeBreeze(); closeCanopy(); closeForest();
  if (new URLSearchParams(location.search).get('view') !== 'infra') { view = { tab: 'systems' }; history.pushState(null, '', urlFor(view)); }
  set(true);
}
/** Switch tab inside the page. */
export function setInfraTab(tab: InfraTab) {
  view = { tab };
  history.pushState(null, '', urlFor(view));
  set(open);
}
/** Called by app navigation. The caller owns the URL. */
export function closeInfra() { if (open) set(false); }
/** After a settings-only URL change, put ?view=infra back while the page is open. */
export function keepInfraUrl() { if (open && new URLSearchParams(location.search).get('view') !== 'infra') history.replaceState(null, '', urlFor(view)); }

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useInfraRoute = () => useSyncExternalStore(subscribe, () => open);
export const useInfraView = () => { useSyncExternalStore(subscribe, () => view); return view; };
