import { useSyncExternalStore } from 'react';
import { closeBoard } from '../board/route';
import { closeInbox } from '../inbox/route';
import { closeAutomations } from '../automationsRoute';
import { closeBreeze } from '../breeze/route';
import { closeCanopy } from '../canopies/route';
import { closeForest } from '../forest/route';

/**
 * Infrastructure page URL state, one writer for both tabs. The URL is ?view=infra plus the page params:
 * tab=graph, Systems params status src q card day, Work graph params prefixed g.
 * Settings opens over the page.
 */
export type InfraTab = 'systems' | 'graph';
const SYSTEMS_KEYS = new Set(['status', 'src', 'q', 'card', 'day']);

const urlFor = (p: URLSearchParams) => { const s = p.toString(); return `?view=infra${s ? `&${s}` : ''}`; };
const readParams = () => { const p = new URLSearchParams(location.search); p.delete('view'); return p; };
const read = (prev: boolean) => {
  const view = new URLSearchParams(location.search).get('view');
  return view === 'infra' || (view === 'settings' && prev);
};
let open = typeof window !== 'undefined' && read(false);
let params = typeof window !== 'undefined' ? readParams() : new URLSearchParams();
let view = { tab: (params.get('tab') === 'graph' ? 'graph' : 'systems') as InfraTab };
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());
const setParams = (p: URLSearchParams) => {
  params = p;
  const tab: InfraTab = p.get('tab') === 'graph' ? 'graph' : 'systems';
  if (tab !== view.tab) view = { tab };
};
const commit = (p: URLSearchParams, push: boolean) => {
  setParams(p);
  history[push ? 'pushState' : 'replaceState'](null, '', urlFor(p));
  notify();
};
const set = (next: boolean) => { open = next; notify(); };
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (new URLSearchParams(location.search).get('view') === 'infra') setParams(readParams());
    set(read(open));
  });
  // Fix with agent starts a chat; the chat, not Infrastructure, is then the current page.
  window.addEventListener('canopy:new-chat', () => set(false));
}

export function openInfra() {
  closeBoard(); closeInbox(); closeAutomations(); closeBreeze(); closeCanopy(); closeForest();
  if (new URLSearchParams(location.search).get('view') !== 'infra') commit(new URLSearchParams(), true);
  set(true);
}
/** Merge a patch into the page params; null deletes a key. Push for steps back/forward should walk, replace while typing. */
export function setInfraParams(patch: Record<string, string | null>, { push }: { push: boolean }) {
  const p = new URLSearchParams(params);
  for (const [k, v] of Object.entries(patch)) { if (v == null || v === '') p.delete(k); else p.set(k, v); }
  commit(p, push);
}
/** Switch tab inside the page: keeps the target tab's params, drops the other tab's. */
export function setInfraTab(tab: InfraTab) {
  const p = new URLSearchParams();
  for (const [k, v] of params) if (tab === 'graph' ? k.startsWith('g') : SYSTEMS_KEYS.has(k)) p.set(k, v);
  if (tab === 'graph') p.set('tab', 'graph');
  commit(p, true);
}
/** Called by app navigation. The caller owns the URL. */
export function closeInfra() { if (open) set(false); }
/** After a settings-only URL change, put ?view=infra back while the page is open. */
export function keepInfraUrl() { if (open && new URLSearchParams(location.search).get('view') !== 'infra') history.replaceState(null, '', urlFor(params)); }

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useInfraRoute = () => useSyncExternalStore(subscribe, () => open);
export const useInfraView = () => useSyncExternalStore(subscribe, () => view);
/** The page params (without view). A new object after every change, so it is safe as a memo dependency. */
export const useInfraParams = () => useSyncExternalStore(subscribe, () => params);
