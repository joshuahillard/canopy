import { useSyncExternalStore } from 'react';

/**
 * When Josh last looked at each chat. A chat is unread when it finished or started waiting after that.
 * The first visit sets a baseline so an existing history does not all show as unread.
 */
const KEY = 'canopy.seen';
type Seen = { since: number; at: Record<string, number>; unread?: Record<string, true> };
const listeners = new Set<() => void>();

function read(): Seen {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (p && typeof p.since === 'number' && p.at && typeof p.at === 'object') {
      return { since: p.since, at: p.at, unread: p.unread && typeof p.unread === 'object' ? p.unread : undefined };
    }
  } catch { /* fall through to a fresh baseline */ }
  const fresh = { since: Date.now(), at: {} };
  try { localStorage.setItem(KEY, JSON.stringify(fresh)); } catch { /* storage full or blocked */ }
  return fresh;
}

let seen: Seen = typeof localStorage === 'undefined' ? { since: 0, at: {} } : read();

if (typeof window !== 'undefined') window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  seen = read();
  for (const l of listeners) l();
});

function publish(next: Seen) {
  seen = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* keep it in memory */ }
  for (const l of listeners) l();
}

export const useSeen = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => seen);

export function markSeen(key: string, at = Date.now()) {
  const unread = { ...seen.unread };
  const hadUnread = key in (seen.unread ?? {});
  delete unread[key];
  const atCur = seen.at[key] ?? 0;
  if (atCur >= at) {
    if (!hadUnread) return;
    publish({ ...seen, unread });
    return;
  }
  publish({ ...seen, unread, at: { ...seen.at, [key]: at } });
}

export function markUnread(key: string) {
  publish({ ...seen, unread: { ...seen.unread, [key]: true } });
}

/** A Canopy chat changes key from live:<id> to its hook key; carry the read time along. */
export function moveSeen(from: string, to: string) {
  if (from === to) return;
  const t = seen.at[from];
  const carryUnread = !!seen.unread?.[from];
  if (t === undefined && !carryUnread) return;
  const at = { ...seen.at };
  if (t !== undefined) {
    at[to] = Math.max(at[to] ?? 0, t);
    delete at[from];
  }
  const unread = { ...seen.unread };
  if (carryUnread) {
    delete unread[from];
    unread[to] = true;
  }
  publish({ ...seen, at, unread });
}

/** Takes each chat's own last-activity time, so the server's clock is the only clock that matters. */
export function markAllSeen(lastByKey: Record<string, number>) {
  const at = { ...seen.at };
  const unread = { ...seen.unread };
  for (const [k, t] of Object.entries(lastByKey)) {
    at[k] = Math.max(at[k] ?? 0, t);
    delete unread[k];
  }
  publish({ ...seen, at, unread });
}

/** The sidebar knows every chat, live ones included, so the palette asks it to mark all read. */
export const MARK_ALL_EVENT = 'canopy:mark-all-read';

/** Unread: the chat stopped (idle, waiting or ended) after Josh last opened it. A running chat is not unread yet. */
export function isUnread(s: Seen, key: string, last: number, status: string): boolean {
  if (status === 'working' || !Number.isFinite(last)) return false;
  if (s.unread?.[key]) return true;
  return last > Math.max(s.since, s.at[key] ?? 0);
}
