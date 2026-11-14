import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { archiveSession, deleteChatForever, unarchiveSession } from './api';
import { byLast } from './chatOrder';
import type { State } from './shared';
import { ARCHIVED_KEY, DELETED_KEY, mergeLive, readJson, type Row } from './sidebarRows';
import { dropQueue, useLiveSessions, useTitles } from './useSession';

/** Archived and deleted chats, shared by the sidebar and Settings > Archive so both agree. They live in this browser, like marks. */
let archived: Record<string, boolean> = readJson(ARCHIVED_KEY, {});
let deleted: Record<string, true> = Object.fromEntries(readJson<string[]>(DELETED_KEY, []).map((k) => [k, true] as const));
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const publish = () => subs.forEach((f) => f());

export const useArchivedKeys = () => useSyncExternalStore(subscribe, () => archived);
export const useDeletedKeys = () => useSyncExternalStore(subscribe, () => deleted);

/** After a settled API call, keep the local mark until the live row matches it. */
const sync = new Map<string, boolean>();

export function mergeArchived(key: string, server: boolean | undefined, keys: Record<string, boolean>) {
  const s = !!server;
  if (calls.has(key)) return !!keys[key];
  if (sync.has(key)) return !!sync.get(key);
  if (key in keys) return !!keys[key];
  return s;
}

/** Drop a browser override once the server flag matches it. */
export function reconcileArchived(key: string, server: boolean | undefined) {
  if (!(key in archived) || calls.has(key)) return;
  const s = !!server;
  const want = sync.get(key);
  if (want !== undefined && s !== want) return;
  if (want !== undefined) sync.delete(key);
  if (archived[key] === s || (want === undefined && archived[key] !== s)) {
    const next = { ...archived };
    delete next[key];
    syncArchived(next);
  }
}

export function markArchived(key: string, on: boolean) {
  const next = { ...archived };
  if (on) next[key] = true;
  else next[key] = false;
  syncArchived(next);
}

function syncArchived(next: Record<string, boolean>) {
  archived = next;
  const stored = Object.fromEntries(Object.entries(next).filter(([, v]) => v));
  localStorage.setItem(ARCHIVED_KEY, JSON.stringify(stored));
  publish();
}

function revertArchived(key: string, accepted: boolean) {
  const next = { ...archived };
  if (accepted) next[key] = true;
  else delete next[key];
  syncArchived(next);
}

export function markDeleted(key: string) {
  deleted = { ...deleted, [key]: true };
  localStorage.setItem(DELETED_KEY, JSON.stringify(Object.keys(deleted)));
  publish();
}

// Per chat with a server call waiting: the newest call, and the mark the server last accepted.
const calls = new Map<string, { latest: number; accepted: boolean }>();
let callCount = 0;

/** Archive or unarchive a chat here and on the server when it is a live Canopy chat. The row can be a snapshot from before an
 *  earlier change (Undo), so the server is always told. Only a failure of the newest call changes the mark, back to what the server last accepted. */
export function setRowArchived(r: Row, on: boolean, refresh: () => void, fail: (e: unknown) => void = console.error): Promise<boolean> {
  const call = calls.get(r.key) ?? { latest: 0, accepted: !!mergeArchived(r.key, r.archived, archived) };
  markArchived(r.key, on);
  if (!r.live) {
    sync.set(r.key, on);
    return Promise.resolve(true);
  }
  const n = call.latest = ++callCount;
  calls.set(r.key, call);
  return (on ? archiveSession(r.live.id) : unarchiveSession(r.live.id))
    .then(() => { call.accepted = on; sync.set(r.key, on); return call.latest === n; },
      (e) => { if (call.latest === n) { sync.delete(r.key); revertArchived(r.key, call.accepted); } fail(e); return false; })
    .finally(() => { if (call.latest === n) { calls.delete(r.key); refresh(); } });
}

export async function deleteRow(r: Row) {
  await deleteChatForever(r.key);
  if (r.live) dropQueue(r.live.id);
  markDeleted(r.key);
  window.dispatchEvent(new CustomEvent('canopy:deleted', { detail: r.key }));
}

/** Every chat, most recent first, with the archive flag applied. Headless runs and deleted chats are left out. */
export function useChatRows(state: State) {
  const { sessions: lives, refresh } = useLiveSessions();
  const titles = useTitles();
  const keys = useArchivedKeys();
  const gone = useDeletedKeys();
  const raw = useMemo(() => byLast(mergeLive(state, lives, titles))
    .filter((r) => !gone[r.key] && !r.headless).reverse(), [state, lives, titles, gone]);
  useEffect(() => { raw.forEach((r) => reconcileArchived(r.key, r.archived)); }, [raw]);
  const rows = useMemo(() => raw.map((r) => ({ ...r, archived: mergeArchived(r.key, r.archived, keys) })), [raw, keys]);
  return { rows, refresh };
}