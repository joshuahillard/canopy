import { useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CanopyMark } from './CanopyMark';

export interface AttentionChat { key: string; title: string; status: string; last: number }

const KEY = 'canopy.attentionSeen';
const read = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };
const REASON: Record<string, string> = { waiting: 'Waiting on you', stale: 'Went quiet' };

/** Chats that need Josh, as a card pinned at the bottom of the chat list. A note stays until he clicks it, which opens the chat;
 *  the same chat comes back only when it needs him again later. */
export function AttentionBubble({ chats, onOpen, now, hasWork = false, children }: { chats: AttentionChat[]; onOpen: (key: string) => void; now: number; hasWork?: boolean; children?: ReactNode }) {
  const [seen, setSeen] = useState(read);
  const reduce = useReducedMotion();
  const open = chats.filter((c) => (seen[c.key] ?? 0) < c.last).sort((a, b) => Number(b.status === 'waiting') - Number(a.status === 'waiting') || b.last - a.last);
  if (!open.length && !hasWork) return null;
  const take = (c: AttentionChat) => {
    const next = { ...seen, [c.key]: c.last };
    localStorage.setItem(KEY, JSON.stringify(next));
    setSeen(next);
    onOpen(c.key);
  };
  return <section aria-label="Needs you and working" className="aw-attention mx-3 mb-2 mt-1 shrink-0">
    {open.length > 0 && <>
    <div className="flex items-center gap-2 px-2.5 pb-1 pt-2 text-[13px] font-medium text-text">
      <CanopyMark size={16} blooming={!reduce} />
      <span>Needs you</span>
      <span className="ml-auto tabular-nums text-text-2">{open.length}</span>
    </div>
    {open.slice(0, 4).map((c) => <motion.button key={c.key} type="button" layout={!reduce} onClick={() => take(c)} title={`Open ${c.title}`}
      className="flex w-full flex-col gap-0.5 rounded-[var(--radius-s)] px-2.5 py-1.5 text-left hover:bg-[var(--glass-fill-hover)]">
      <span className="line-clamp-2 text-[13px] font-medium leading-snug text-text">{c.title}</span>
      <span className="flex items-center gap-1.5 text-[12px]" style={{ color: c.status === 'waiting' ? 'var(--waiting)' : 'var(--text-2)' }}>
        {REASON[c.status] ?? 'Needs a look'}<span className="ml-auto tabular-nums text-text-3">{age(now - c.last)}</span>
      </span>
    </motion.button>)}
    {open.length > 4 && <p className="px-2.5 pb-1.5 text-[12px] text-text-3">and {open.length - 4} more</p>}
    </>}
    {hasWork && <div className={open.length ? 'mt-1 border-t border-border p-1.5' : 'p-1.5'}>{children}</div>}
  </section>;
}

function age(ms: number) {
  const m = Math.max(0, Math.round(ms / 60_000));
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}
