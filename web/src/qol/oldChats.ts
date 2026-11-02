import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listEvents, type EventCursor } from '../api';
import { emptyState, markStale, reduceAll, type Session, type State } from '../shared';

/** ok: the chat is in state now; missing: the server has no events for it; error: the server could not be read. */
export type OldLoad = 'ok' | 'missing' | 'error';
type Folded = { state: State; cursor: EventCursor };

/** Older chats kept in memory besides the open tabs. */
const KEEP_EXTRA = 10;

/** Fold one chat's saved events after `from`, a page at a time; each page is tried three times. */
async function foldFrom(key: string, from: Folded): Promise<Folded> {
  const cut = key.indexOf(':');
  const filters = { host: key.slice(0, cut), session_id: key.slice(cut + 1) };
  let { state, cursor } = from;
  for (;;) {
    let page: Awaited<ReturnType<typeof listEvents>>;
    for (let attempt = 0; ; attempt++) {
      try { page = await listEvents(cursor, filters); break; }
      catch (e) { if (attempt === 2) throw e; await new Promise((r) => setTimeout(r, 500 * 3 ** attempt)); }
    }
    state = reduceAll(state, page.events);
    cursor = page.cursor;
    if (page.events.length < 2000) return { state, cursor };
  }
}

const loads = new Map<string, Promise<Folded | null>>();

/** Rebuild a chat the live state no longer replays (older than two days) from its saved events. */
function loadOldChat(key: string): Promise<Folded | null> {
  const cut = key.indexOf(':');
  if (cut <= 0 || cut === key.length - 1) return Promise.resolve(null);
  let load = loads.get(key);
  if (!load) {
    load = foldFrom(key, { state: emptyState(), cursor: { since: new Date(0).toISOString(), offset: '0' } }).then((f) => (f.state.sessions[key] ? f : null));
    loads.set(key, load);
    const settle = () => { loads.delete(key); };
    load.then(settle, settle);
  }
  return load;
}

/**
 * Live state plus older chats opened from search or a message link. The live state holds only a resumed old chat's
 * new events, so the folded copy wins and catches up from its cursor whenever the live copy changes.
 */
export function useOldChats(live: State): [State, (key: string) => Promise<OldLoad>, (keep: string[]) => void] {
  const [olds, setOlds] = useState<Map<string, Folded>>(() => new Map());
  const oldsRef = useRef(olds);
  oldsRef.current = olds;
  const put = useCallback((key: string, f: Folded) => setOlds((o) => { const n = new Map(o); n.delete(key); return n.set(key, f); }), []);

  const load = useCallback(async (key: string): Promise<OldLoad> => {
    const had = oldsRef.current.get(key);
    if (had) { put(key, had); return 'ok'; }
    try {
      const f = await loadOldChat(key);
      if (!f) return 'missing';
      if (!oldsRef.current.has(key)) put(key, f);
      return 'ok';
    } catch { return 'error'; }
  }, [put]);

  const seen = useRef(new Map<string, Session>());
  const syncing = useRef(new Set<string>());
  const again = useRef(new Set<string>());
  useEffect(() => {
    for (const key of olds.keys()) {
      const s = live.sessions[key];
      if (!s || seen.current.get(key) === s) continue;
      seen.current.set(key, s);
      if (syncing.current.has(key)) { again.current.add(key); continue; }
      syncing.current.add(key);
      void (async () => {
        try {
          do {
            again.current.delete(key);
            const f = oldsRef.current.get(key);
            if (!f) return;
            const next = await foldFrom(key, f);
            if (oldsRef.current.has(key)) { oldsRef.current = new Map(oldsRef.current).set(key, next); put(key, next); }
          } while (again.current.has(key));
        } catch { /* the next live event for this chat tries again */ }
        finally { syncing.current.delete(key); }
      })();
    }
  }, [live, olds, put]);

  const keep = useCallback((keys: string[]) => setOlds((o) => {
    const wanted = new Set(keys);
    const drop = [...o.keys()].filter((k) => !wanted.has(k)).slice(0, -KEEP_EXTRA);
    if (!drop.length) return o;
    const n = new Map(o);
    for (const k of drop) { n.delete(k); seen.current.delete(k); }
    return n;
  }), []);

  const state = useMemo(() => {
    if (!olds.size) return live;
    const now = new Date().toISOString();
    const sessions = { ...live.sessions };
    for (const [key, f] of olds) { const s = markStale(f.state, now).sessions[key]; if (s) sessions[key] = s; }
    return { ...live, sessions };
  }, [live, olds]);
  return [state, load, keep];
}
