import { useEffect, useRef, useState } from 'react';
import { BellDot, X } from 'lucide-react';
import type { State } from '../shared';
import { cleanTitle } from '../sessions';
import { useTitles } from '../useSession';
import type { Change } from './notify';
import { awayChanges, look, type Seen } from './away';

const AWAY_MS = 5 * 60_000;
const VERB: Record<Change['kind'], string> = { waiting: 'is waiting on you', finished: 'finished', agent: 'had an agent return' };

/**
 * After Canopy has been in the background for five minutes or more, list what changed: chats that
 * finished, chats that wait on Josh, and agents that returned. Each line opens its chat.
 */
export function AwayDigest({ state, live }: { state: State; live: boolean }) {
  const titles = useTitles();
  const left = useRef<{ at: number; snap: Seen } | null>(null);
  const due = useRef(false);
  const [items, setItems] = useState<Change[] | null>(null);
  // Only a live state is a fair baseline; a replayed one would report history as news.
  const liveState = useRef<State | null>(null);
  if (live) liveState.current = state;

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) { left.current = liveState.current ? { at: Date.now(), snap: look(liveState.current) } : null; due.current = false; }
      else if (left.current && Date.now() - left.current.at >= AWAY_MS) due.current = true;
      else left.current = null;
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // The app reloads the full state when the tab comes back; compare once that arrives.
  useEffect(() => {
    if (!due.current || !left.current || !live) return;
    const found = awayChanges(left.current.snap, state);
    due.current = false;
    left.current = null;
    // Keep the strongest change per chat: waiting, then finished, then an agent return.
    const rank = { waiting: 3, finished: 2, agent: 1 } as const;
    const byChat = new Map<string, Change>();
    for (const c of found) if (!byChat.has(c.key) || rank[c.kind] > rank[byChat.get(c.key)!.kind]) byChat.set(c.key, c);
    if (byChat.size) setItems([...byChat.values()].sort((a, b) => rank[b.kind] - rank[a.kind]));
  }, [state, live]);

  if (!items) return null;
  const open = (key: string) => { window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: key })); setItems(null); };
  return <section role="region" aria-label="While you were away" className="aw-away">
    <div className="flex items-center gap-2">
      <BellDot size={15} aria-hidden className="text-accent-text" />
      <h2 className="flex-1 text-[14px] font-semibold text-text">While you were away</h2>
      <button type="button" className="aw-reconnect-btn" aria-label="Dismiss" onClick={() => setItems(null)}><X size={13} aria-hidden /></button>
    </div>
    <ul className="mt-2 flex flex-col">
      {items.slice(0, 6).map((c) => {
        const s = state.sessions[c.key];
        const title = titles[c.key] ?? (cleanTitle(s?.ask ?? '') || 'A chat');
        return <li key={c.key}>
          <button type="button" onClick={() => open(c.key)} className="flex w-full items-baseline gap-2 rounded-[6px] px-2 py-1.5 text-left hover:bg-hover">
            <span aria-hidden className="mt-1.5 h-1.5 w-1.5 shrink-0 self-start rounded-full" style={{ background: c.kind === 'waiting' ? 'var(--waiting)' : 'var(--done)' }} />
            <span className="min-w-0 text-[13px] text-text-2"><span className="text-text">{title}</span> {VERB[c.kind]}</span>
          </button>
        </li>;
      })}
    </ul>
    {items.length > 6 && <p className="px-2 pt-1 text-[12px] text-text-3">and {items.length - 6} more</p>}
  </section>;
}
