import { useSyncExternalStore } from 'react';
import { closeBoard } from './board/route';
import { closeWorkItems } from './connectors/route';
import { openCanopy, currentCanopyId } from './canopies/route';
import { call } from './settings/ui';

/** Automations page open state. The URL is ?view=automations; Settings opens over it like it does over Health. */
const PAGE_URL = '?view=automations';
const read = (prev: boolean) => {
  const view = new URLSearchParams(location.search).get('view');
  return view === 'automations' || (view === 'settings' && prev);
};
let open = read(false);
const subs = new Set<() => void>();
const set = (next: boolean) => { open = next; subs.forEach((f) => f()); };

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => set(read(open)));
  // Old ?view=automations links open the automations inside a Canopy.
  // Defer until canopies/route has finished loading; it imports this module and currentCanopyId is not ready yet.
  if (open) queueMicrotask(() => void showAutomations(true));
}

export const openAutomations = () => showAutomations(false);

async function showAutomations(replace: boolean) {
  const from = location.href;
  const id = currentCanopyId() ?? (await call<{ canopies: { id: string }[] }>('api/canopies')).data?.canopies[0]?.id;
  if (replace && location.href !== from) return;
  if (id) { set(false); return openCanopy(id, 'automations', replace); }
  closeBoard();
  closeWorkItems();
  if (location.search !== PAGE_URL) history.pushState(null, '', PAGE_URL);
  set(true);
}

/** What the sidebar asked the page to open: an automation, a new one in a project folder, or the failed runs list. */
let target: { id?: string; cwd?: string; runs?: 'failed' } | null = null;
export const takeAutomationTarget = () => { const t = target; target = null; return t; };
export function openAutomation(t: { id?: string; cwd?: string; runs?: 'failed' }) {
  target = t;
  window.dispatchEvent(new Event('canopy:automation-target'));
  return openAutomations();
}

/** Called by app navigation. The caller owns the URL. */
export function closeAutomations() {
  if (open) set(false);
}

/** After the app writes a settings-only URL change, put ?view=automations back while the page is open. */
export function keepAutomationsUrl() {
  if (open && location.search !== PAGE_URL) history.replaceState(null, '', PAGE_URL);
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useAutomationsRoute(): boolean {
  return useSyncExternalStore(subscribe, () => open);
}
