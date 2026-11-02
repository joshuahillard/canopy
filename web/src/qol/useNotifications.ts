import { useEffect, useRef } from 'react';
import type { State } from '../shared';
import { cleanTitle } from '../sessions';
import { useTitles } from '../useSession';
import { changes, getNotify, inQuietHours, permission, showNotification, snapshot, type Change, type Kind, type NotifyPrefs } from './notify';

const HEADLINE: Record<Kind, string> = { waiting: 'Waiting on you', finished: 'Finished', agent: 'Agent returned' };
const WANTS: Record<Kind, keyof NotifyPrefs> = { waiting: 'onWaiting', finished: 'onFinished', agent: 'onAgent' };

/** Desktop notifications for chats that need Josh or just finished. Pass enabled=false while scrubbing. */
export function useNotifications(state: State, enabled: boolean) {
  const titles = useTitles();
  const prev = useRef<ReturnType<typeof snapshot> | null>(null);
  const titlesRef = useRef(titles);
  titlesRef.current = titles;
  useEffect(() => {
    const before = prev.current;
    prev.current = snapshot(state);
    if (!before || !enabled) return;
    const p = getNotify();
    if (!p.desktop || permission() !== 'granted' || inQuietHours(p)) return;
    if (p.onlyHidden && !document.hidden && document.hasFocus()) return;
    // One notification per chat: waiting outranks finished, which outranks an agent return.
    const byChat = new Map<string, Change>();
    const rank: Record<Kind, number> = { waiting: 3, finished: 2, agent: 1 };
    for (const c of changes(before, state)) {
      if (!p[WANTS[c.kind]]) continue;
      const have = byChat.get(c.key);
      if (!have || rank[c.kind] > rank[have.kind]) byChat.set(c.key, c);
    }
    for (const c of byChat.values()) {
      const s = state.sessions[c.key];
      const title = titlesRef.current[c.key] ?? cleanTitle(s?.ask ?? '') ?? 'Chat';
      showNotification(`${HEADLINE[c.kind]}: ${title}`, [c.detail, s?.host].filter(Boolean).join(' · '), c.key);
    }
  }, [state, enabled]);
}
