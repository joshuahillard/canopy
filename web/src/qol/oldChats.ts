import { useCallback, useMemo, useState } from 'react';
import { listEvents, type EventCursor } from '../api';
import { emptyState, markStale, reduce, type Session, type State } from '../shared';

const PAGES = 10;
const loads = new Map<string, Promise<Session | null>>();

/** Rebuild a chat the live state no longer replays (older than two days) from its saved events. */
function loadOldChat(key: string): Promise<Session | null> {
  const cut = key.indexOf(':');
  if (cut <= 0 || cut === key.length - 1) return Promise.resolve(null);
  let load = loads.get(key);
  if (!load) {
    load = (async () => {
      const filters = { host: key.slice(0, cut), session_id: key.slice(cut + 1) };
      let cursor: EventCursor = { since: new Date(0).toISOString(), offset: '0' };
      let state = emptyState();
      for (let page = 0; page < PAGES; page++) {
        const { events, cursor: next } = await listEvents(cursor, filters);
        for (const ev of events) state = reduce(state, ev);
        if (events.length < 2000) break;
        cursor = next;
      }
      return markStale(state, new Date().toISOString()).sessions[key] ?? null;
    })().catch(() => null);
    loads.set(key, load);
    void load.then((s) => { if (!s) loads.delete(key); });
  }
  return load;
}

/** Live state plus any older chats opened from search or a message link; live data wins for the same key. */
export function useOldChats(live: State): [State, (key: string) => Promise<boolean>] {
  const [olds, setOlds] = useState<Record<string, Session>>({});
  const state = useMemo(() => (Object.keys(olds).length ? { ...live, sessions: { ...olds, ...live.sessions } } : live), [live, olds]);
  const load = useCallback(async (key: string) => {
    const session = await loadOldChat(key);
    if (session) setOlds((o) => (o[key] ? o : { ...o, [key]: session }));
    return !!session;
  }, []);
  return [state, load];
}
