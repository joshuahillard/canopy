import { useEffect, useRef, useState } from 'react';
import { Archive, CheckCheck, Hash, Pin, Star, X } from 'lucide-react';
import { getMarks, normTag, setMark } from './chatMarks';
import { markAllSeen } from './unread';

/**
 * Multi-select for the chat list. Ctrl or Cmd click toggles one chat, Shift click selects a range
 * from the last one. click() returns true when it handled the click, so the tile does not open.
 */
export function useChatSelection(eligible: string[]) {
  const [selected, setSelected] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  // Chats that leave the list (filter, archive, delete) leave the selection too.
  const eligibleKey = eligible.join('|');
  useEffect(() => {
    setSelected((s) => { const next = s.filter((k) => eligible.includes(k)); return next.length === s.length ? s : next; });
    if (anchor.current && !eligible.includes(anchor.current)) anchor.current = null;
  }, [eligibleKey]);
  useEffect(() => {
    if (!selected.length) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role="dialog"],[role="menu"]')) { setSelected([]); anchor.current = null; } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected.length]);
  /** order: the chat keys as they appear on screen, so a range matches what Josh sees. */
  const click = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, key: string, order: string[]): boolean => {
    if (e.shiftKey && (anchor.current || selected.length)) {
      const from = order.indexOf(anchor.current ?? selected[selected.length - 1]);
      const to = order.indexOf(key);
      if (from < 0 || to < 0) return false;
      const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
      setSelected((s) => [...new Set([...s, ...range])]);
      return true;
    }
    if (e.ctrlKey || e.metaKey) {
      anchor.current = key;
      setSelected((s) => (s.includes(key) ? s.filter((k) => k !== key) : [...s, key]));
      return true;
    }
    if (selected.length) setSelected([]);
    anchor.current = key;
    return false;
  };
  return { selected, has: (key: string) => selected.includes(key), click, clear: () => { setSelected([]); anchor.current = null; } };
}

const btn = 'inline-flex h-8 items-center gap-1.5 rounded-[6px] px-2 text-[13px] text-text-2 hover:bg-hover hover:text-text';

/** Actions for every selected chat at once. */
export function BulkBar({ keys, lastOf, onArchive, onClear }: { keys: string[]; lastOf: (key: string) => number; onArchive: (keys: string[]) => void; onClear: () => void }) {
  const [tagging, setTagging] = useState(false);
  const [tag, setTag] = useState('');
  if (!keys.length) return null;
  const marks = getMarks();
  // Star and pin turn on for all unless all already have it, then off for all, like most mail apps.
  const toggle = (field: 'starred' | 'pinned') => {
    const on = !keys.every((k) => marks[k]?.[field]);
    for (const k of keys) setMark(k, { [field]: on });
  };
  const addTag = () => {
    const t = normTag(tag);
    if (t) for (const k of keys) { const tags = getMarks()[k]?.tags ?? []; if (!tags.includes(t)) setMark(k, { tags: [...tags, t].sort() }); }
    setTag(''); setTagging(false);
  };
  const allStarred = keys.every((k) => marks[k]?.starred);
  const allPinned = keys.every((k) => marks[k]?.pinned);
  // Every action shows its word under the icon, so nothing has to be guessed or hovered.
  const actions = [
    { id: 'star', icon: Star, label: allStarred ? 'Unstar' : 'Star', run: () => toggle('starred') },
    { id: 'pin', icon: Pin, label: allPinned ? 'Unpin' : 'Pin', run: () => toggle('pinned') },
    { id: 'tag', icon: Hash, label: 'Tag', run: () => setTagging(true) },
    { id: 'read', icon: CheckCheck, label: 'Mark read', run: () => { markAllSeen(Object.fromEntries(keys.map((k) => [k, lastOf(k)]))); onClear(); } },
    { id: 'archive', icon: Archive, label: 'Archive', run: () => { onArchive(keys); onClear(); } },
  ];
  // data-escape-owner: while chats are selected, Escape clears them instead of stopping a running turn.
  return <div role="toolbar" aria-label={`${keys.length} chats selected`} data-escape-owner className="aw-bulkbar">
    <div className="flex items-center">
      <span className="px-1 text-[13px] font-medium tabular-nums text-text">{keys.length} selected</span>
      <button type="button" className={`${btn} ml-auto`} aria-label="Clear selection" onClick={onClear}><X size={14} aria-hidden />Clear</button>
    </div>
    {tagging
      ? <form className="flex min-w-0 items-center gap-1 px-1" onSubmit={(e) => { e.preventDefault(); addTag(); }}>
        <Hash size={14} aria-hidden className="shrink-0 text-text-3" />
        <input autoFocus value={tag} onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setTagging(false); } }}
          aria-label={`Tag to add to ${keys.length} chats`} placeholder={`Tag for ${keys.length} chats`} className="h-8 min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-text-3" />
        <button type="submit" className={btn}>Add</button>
      </form>
      : <div className="flex justify-between">
        {actions.map(({ id, icon: Icon, label, run }) => <button key={id} type="button" className="aw-bulkbar-act" onClick={run}><Icon size={16} aria-hidden />{label}</button>)}
      </div>}
  </div>;
}
