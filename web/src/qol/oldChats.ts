import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listEvents, type EventCursor } from '../api';
import { emptyState, markStale, reduceAll, type Session, type State } from '../shared';

/** ok: the chat is in state now; missing: the server has no events for it; error: the server could not be read. */
export type OldLoad = 'ok' | 'missing' | 'error';
type Folded = { state: State; cursor: EventCursor };
// The server fills these on live subagents from their transcripts; saved events never carry them.
const TRANSCRIPT_FIELDS = ['model', 'tokens', 'tokensByModel', 'usageMessageIds', 'engine_model', 'engine_tokens'] as const;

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

/** The folded chat with the transcript model and usage the server put on its live subagents. */
function withTranscripts(folded: Session, live: Session | undefined): Session {
  if (!live) return folded;
  const subagents = { ...folded.subagents };
  for (const [id, sub] of Object.entries(live.subagents ?? {})) {
    const own = subagents[id];
    if (!own) { subagents[id] = sub; continue; }
    const next = { ...own };
    for (const f of TRANSCRIPT_FIELDS) if (sub[f] !== undefined) (next as Record<string, unknown>)[f] = sub[f];
    subagents[id] = next;
  }
  return { ...folded, subagents };
}

/**
 * Live state plus older chats opened from search or a message link. The live state holds only a resumed old chat's
 * new events, so the folded copy wins and catches up from its cursor whenever the live copy changes.
 */
export function useOldChats(live: State): [State, (key: string) => Promise<OldLoad>, (keep: string[]) => void] {
  const [olds, setOlds] = useState<Map<string, Folded>>(() => new Map());
  const oldsRef = useRef(olds);
  oldsRef.current = olds;
  const wanted = useRef(new Set<string>());
  const seen = useRef(new Map<string, string>());
  // Keep the open chats and the KEEP_EXTRA most recent others.
  const prune = useCallback((o: Map<string, Folded>) => {
    const drop = [...o.keys()].filter((k) => !wanted.current.has(k)).slice(0, -KEEP_EXTRA);
    if (!drop.length) return o;
    const n = new Map(o);
    for (const k of drop) { n.delete(k); seen.current.delete(k); }
    return n;
  }, []);
  const put = useCallback((key: string, f: Folded) => setOlds((o) => { const n = new Map(o); n.delete(key); return prune(n.set(key, f)); }), [prune]);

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

  const syncing = useRef(new Set<string>());
  const again = useRef(new Set<string>());
  useEffect(() => {
    for (const key of olds.keys()) {
      const s = live.sessions[key];
      // Every live event clones every session, so the chat's own last event time says whether it moved.
      if (!s || seen.current.get(key) === s.last_seen) continue;
      seen.current.set(key, s.last_seen);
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
        } catch { seen.current.delete(key); /* the next live update tries this chat again */ }
        finally { syncing.current.delete(key); }
      })();
    }
  }, [live, olds, put]);

  const keep = useCallback((keys: string[]) => { wanted.current = new Set(keys); setOlds(prune); }, [prune]);

  const state = useMemo(() => {
    if (!olds.size) return live;
    const now = new Date().toISOString();
    const sessions = { ...live.sessions };
    for (const [key, f] of olds) {
      const s = markStale(f.state, now).sessions[key];
      if (s) sessions[key] = withTranscripts(s, live.sessions[key]);
    }
    return { ...live, sessions };
  }, [live, olds]);
  return [state, load, keep];
}
