// Unseen tracking for inbox items, ported from MonoCode inboxSeen.ts. The server holds the state so every device agrees.
import { useSyncExternalStore } from 'react';
import { getInboxSeen, postInboxSeen } from './api.ts';
import type { InboxItem, InboxSeenState } from './inboxModel';

const LOCAL_KEY = 'canopy.inboxSeen';
let state: InboxSeenState | null = null;
let started = false;
let offline = false;
const subs = new Set<() => void>();
const set = (next: InboxSeenState) => { state = next; subs.forEach((f) => f()); };

export const inboxKey = (item: { provider: string; id: string }) => `${item.provider}:${item.id}`;
const stamp = (item: { updatedAt: string }) => Date.parse(item.updatedAt) || 0;
const stamps = (items: InboxItem[]) => Object.fromEntries(items.map((i) => [inboxKey(i), stamp(i)]));

export function isInboxItemUnseen(s: InboxSeenState | null, item: InboxItem): boolean {
  if (!s?.seeded) return false;
  const was = s.items[inboxKey(item)];
  return was == null || stamp(item) > was;
}
export const unseenInboxItems = (s: InboxSeenState | null, items: InboxItem[]) => items.filter((i) => isInboxItemUnseen(s, i));

const empty = (): InboxSeenState => ({ seeded: false, items: {}, hiddenLinearTeams: [], hiddenLinearProjects: [] });
const readLocal = (): InboxSeenState => {
  try { return { ...empty(), ...JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}') }; } catch { return empty(); }
};
const saveLocal = (s: InboxSeenState) => { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(s)); } catch { /* quota */ } };

/** Post to the server; when that fails, keep the change in the local copy. */
async function write(body: Parameters<typeof postInboxSeen>[0], local: (s: InboxSeenState) => InboxSeenState) {
  if (!offline) {
    try { set(await postInboxSeen(body)); return; } catch { offline = true; }
  }
  const next = local(state ?? readLocal());
  saveLocal(next);
  set(next);
}

function load() {
  if (started) return;
  started = true;
  getInboxSeen().then(set, () => { offline = true; set(readLocal()); });
}

export function useInboxSeen(): InboxSeenState | null {
  load();
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);
}

/** Each source's first fetch is remembered so its existing items do not badge, a source connected later included.
 *  Pass the sources that were fetched so an empty first fetch counts too; a `provider:` key records the source. */
export const seedInboxSeen = (items: InboxItem[], providers: string[] = items.map((i) => i.provider)) => {
  const known = new Set(Object.keys(state?.items ?? {}).map((k) => k.slice(0, k.indexOf(':'))));
  const fresh = new Set(state?.seeded ? providers.filter((p) => !known.has(p)) : providers);
  if (!fresh.size) return Promise.resolve();
  const now = Date.now();
  const seed = { ...Object.fromEntries([...fresh].map((p) => [`${p}:`, now])), ...stamps(items.filter((i) => fresh.has(i.provider))) };
  if (!state?.seeded) return write({ seed }, (s) => (s.seeded ? s : { ...s, seeded: true, items: { ...s.items, ...seed } }));
  return write({ seen: seed }, (s) => ({ ...s, items: { ...s.items, ...seed } }));
};
export const markInboxSeen = (items: InboxItem[]) => {
  if (!items.length) return Promise.resolve();
  const seen = stamps(items);
  return write({ seen }, (s) => {
    const next = { ...s.items };
    for (const [k, v] of Object.entries(seen)) next[k] = Math.max(next[k] ?? 0, v);
    return { ...s, items: next };
  });
};
export const setHiddenLinear = (v: { teams?: string[]; projects?: string[] }) =>
  write({ hiddenLinearTeams: v.teams, hiddenLinearProjects: v.projects }, (s) => ({
    ...s, hiddenLinearTeams: v.teams ?? s.hiddenLinearTeams, hiddenLinearProjects: v.projects ?? s.hiddenLinearProjects,
  }));

/** Test hook: forget loaded state. */
export const resetInboxSeen = () => { state = null; started = false; offline = false; };
