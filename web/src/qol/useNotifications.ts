import { useEffect, useRef } from 'react';
import { reduce, type HookEvent, type State } from '../shared';
import { cleanTitle } from '../sessions';
import { useTitles } from '../useSession';
import { mergeArchived, useArchivedKeys, useDeletedKeys } from '../archive';
import { useLiveSessions } from '../useSession';
import { changes, getNotify, inQuietHours, permission, showNotification, snapshot, useNotify, type Change, type Kind, type NotifyPrefs } from './notify';

const HEADLINE: Record<Kind, string> = { waiting: 'Waiting on you', finished: 'Finished', agent: 'Agent returned' };
const WANTS: Record<Kind, keyof NotifyPrefs> = { waiting: 'onWaiting', finished: 'onFinished', agent: 'onAgent' };
const RANK: Record<Kind, number> = { waiting: 3, finished: 2, agent: 1 };

function announce(before: ReturnType<typeof snapshot>, state: State, titles: Record<string, string>, skip: (key: string) => boolean) {
  const p = getNotify();
  if (!p.desktop || permission() !== 'granted' || inQuietHours(p)) return;
  if (p.onlyHidden && !document.hidden && document.hasFocus()) return;
  // One notification per chat: waiting outranks finished, which outranks an agent return.
  const byChat = new Map<string, Change>();
  for (const c of changes(before, state, skip)) {
    if (!p[WANTS[c.kind]]) continue;
    const have = byChat.get(c.key);
    if (!have || RANK[c.kind] > RANK[have.kind]) byChat.set(c.key, c);
  }
  for (const c of byChat.values()) {
    const s = state.sessions[c.key];
    const title = titles[c.key] ?? (cleanTitle(s?.ask ?? '') || 'Chat');
    showNotification(`${HEADLINE[c.kind]}: ${title}`, [c.detail, s?.host].filter(Boolean).join(' · '), c.key);
  }
}

/**
 * Desktop notifications for chats that need Josh or just finished.
 * The app closes its live stream while the tab is hidden, so the notifier keeps its own stream then.
 * Pass live=false while scrubbing; the baseline resets when live returns so replayed history never announces.
 */
export function useNotifications(state: State, live: boolean) {
  const titles = useTitles();
  const prefs = useNotify();
  const prev = useRef<ReturnType<typeof snapshot> | null>(null);
  const titlesRef = useRef(titles);
  titlesRef.current = titles;
  const archived = useArchivedKeys();
  const deleted = useDeletedKeys();
  const { sessions: lives } = useLiveSessions();
  const archivedRef = useRef(archived);
  const deletedRef = useRef(deleted);
  const livesRef = useRef(lives);
  archivedRef.current = archived;
  deletedRef.current = deleted;
  livesRef.current = lives;
  const skip = useRef<(key: string) => boolean>(() => false);
  skip.current = (key) => {
    if (deletedRef.current[key]) return true;
    const suffix = key.slice(key.indexOf(':') + 1);
    const server = livesRef.current.find((l) => l.id === suffix || l.claudeSessionId === suffix)?.archived;
    return !!mergeArchived(key, server, archivedRef.current);
  };

  useEffect(() => {
    if (!live) { prev.current = null; return; }
    if (document.hidden) return;
    const before = prev.current;
    prev.current = snapshot(state);
    if (before) announce(before, state, titlesRef.current, skip.current);
  }, [state, live]);

  useEffect(() => {
    if (!prefs.desktop) return;
    let es: EventSource | null = null;
    let own: State | null = null;
    const step = (next: State) => {
      own = next;
      const before = prev.current;
      prev.current = snapshot(next);
      if (before) announce(before, next, titlesRef.current, skip.current);
    };
    const sync = () => {
      if (!document.hidden) { es?.close(); es = null; own = null; return; }
      if (es) return;
      es = new EventSource('api/stream');
      es.addEventListener('state', (e) => step(JSON.parse((e as MessageEvent).data)));
      es.addEventListener('event', (e) => { if (own) step(reduce(own, JSON.parse((e as MessageEvent).data) as HookEvent)); });
    };
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => { document.removeEventListener('visibilitychange', sync); es?.close(); };
  }, [prefs.desktop]);
}
