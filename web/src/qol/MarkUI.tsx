import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Hash, Pin, Plus, Star, Tag } from 'lucide-react';
import { allTags, getMarks, normTag, setMark, STARRED_FILTER, TAG_FILTER, tagHue, toggleTag, useChatMarks } from './chatMarks';

const itemCls = 'flex h-7 w-full items-center gap-2 rounded-[4px] px-2 text-left text-[13px] text-text-2 hover:bg-hover hover:text-text';

/** Pin, star and tag entries for a chat's action menu. */
export function MarkMenuItems({ chatKey, onClose, onTags }: { chatKey: string; onClose: (refocus?: boolean) => void; onTags: () => void }) {
  const mark = useChatMarks()[chatKey] ?? {};
  return <>
    <button type="button" role="menuitem" className={itemCls} onClick={() => { onClose(); setMark(chatKey, { pinned: !mark.pinned }); }}>
      <Pin size={14} aria-hidden />{mark.pinned ? 'Unpin' : 'Pin to top'}
    </button>
    <button type="button" role="menuitem" className={itemCls} onClick={() => { onClose(); setMark(chatKey, { starred: !mark.starred }); }}>
      <Star size={14} aria-hidden />{mark.starred ? 'Remove star' : 'Star'}
    </button>
    {/* No refocus here: the tag editor takes focus, and a late refocus would pull it out of the tag box. */}
    <button type="button" role="menuitem" className={itemCls} onClick={() => { onClose(false); onTags(); }}>
      <Tag size={14} aria-hidden />{mark.tags?.length ? 'Edit tags' : 'Add tags'}
    </button>
  </>;
}

export function TagChip({ tag, onClick, pressed, count }: { tag: string; onClick?: () => void; pressed?: boolean; count?: number }) {
  const style = { '--tag-h': tagHue(tag) } as React.CSSProperties;
  const label = `Show chats tagged ${tag}${count ? ` (${count})` : ''}`;
  return onClick
    ? <button type="button" className="aw-tag" data-pressed={pressed || undefined} aria-pressed={pressed} aria-label={label} title={label} style={style} onClick={onClick}>#{tag}{count ? <span className="ml-1 opacity-70 tabular-nums">{count}</span> : null}</button>
    : <span className="aw-tag" style={style}>#{tag}</span>;
}

/** Pin and star glyphs plus tag chips on a chat tile. */
export function MarkBadges({ chatKey, tagsOnly = false }: { chatKey: string; tagsOnly?: boolean }) {
  const mark = useChatMarks()[chatKey];
  if (!mark || ((tagsOnly || (!mark.pinned && !mark.starred)) && !mark.tags?.length)) return null;
  return <span className="flex min-w-0 flex-wrap items-center gap-1">
    {!tagsOnly && mark.pinned && <Pin size={11} className="shrink-0 text-text-3" aria-label="Pinned" role="img" />}
    {!tagsOnly && mark.starred && <Star size={11} className="shrink-0 fill-current text-[var(--waiting)]" aria-label="Starred" role="img" />}
    {mark.tags?.map((t) => <TagChip key={t} tag={t} />)}
  </span>;
}

/** Popover to add or remove tags on one chat. */
export function TagEditor({ chatKey, onClose }: { chatKey: string; onClose: (refocus?: boolean) => void }) {
  const marks = useChatMarks();
  const mine = marks[chatKey]?.tags ?? [];
  const [draft, setDraft] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  // The popover lives in a portal so a folder's overflow cannot clip it; it sits under the tile's top-right corner.
  useLayoutEffect(() => {
    const tile = anchor.current?.parentElement?.getBoundingClientRect();
    if (tile) setPos({ top: Math.min(tile.top + 32, window.innerHeight - 300), right: Math.max(8, window.innerWidth - tile.right + 8) });
  }, []);
  useEffect(() => {
    if (!pos) return;
    input.current?.focus();
    // A click elsewhere already chose where focus goes, so closing that way does not refocus the chat.
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close.current(false); };
    // Escape works wherever focus went; Tab wraps inside the popover.
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab' || !ref.current) return;
      const items = [...ref.current.querySelectorAll<HTMLElement>('input,button')];
      const i = items.indexOf(document.activeElement as HTMLElement);
      if (i < 0 || (e.shiftKey ? i === 0 : i === items.length - 1)) { e.preventDefault(); items[e.shiftKey ? items.length - 1 : 0]?.focus(); }
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true); };
  }, [!!pos]);
  const known = allTags(marks).map((t) => t.tag);
  const q = normTag(draft);
  const options = [...new Set([...mine, ...known])].filter((t) => !q || t.includes(q));
  // Enter only adds; removing is a click on a checked tag.
  // Read the box itself: Enter can arrive before React re-renders with the newest text.
  const add = (text = draft) => {
    const t = normTag(text);
    if (!t) return;
    if (!(getMarks()[chatKey]?.tags ?? []).includes(t)) toggleTag(chatKey, t);
    setDraft('');
  };
  return <span ref={anchor} hidden>{pos && createPortal(<div ref={ref} role="dialog" aria-label="Tags" style={{ top: pos.top, right: pos.right }} className="glass fixed z-50 w-56 rounded-[8px] p-2">
    <label className="flex h-8 items-center gap-1.5 rounded-[var(--radius-s)] border border-border bg-[var(--raised)] px-2 text-text-3">
      <Hash size={13} aria-hidden />
      <input ref={input} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add or find a tag" aria-label="Tag name"
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(e.currentTarget.value); } }}
        className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-text-3" />
    </label>
    <div className="mt-1.5 max-h-48 overflow-y-auto">
      {options.map((t) => <button key={t} type="button" className={itemCls} aria-pressed={mine.includes(t)} onClick={() => toggleTag(chatKey, t)}>
        <span className="aw-tag-dot" style={{ '--tag-h': tagHue(t) } as React.CSSProperties} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{t}</span>
        {mine.includes(t) && <Check size={13} aria-hidden className="text-accent-text" />}
      </button>)}
      {q && !options.includes(q) && <button type="button" className={itemCls} onClick={() => add()}><Plus size={13} aria-hidden />Create “{q}”</button>}
      {!options.length && !q && <p className="px-2 py-1.5 text-[12px] text-text-3">Type a name and press Enter.</p>}
    </div>
    <div className="mt-1 flex justify-end border-t border-border pt-1.5">
      <button type="button" className="rounded-[4px] px-2 py-1 text-[12px] text-text-2 hover:bg-hover hover:text-text" onClick={() => onClose()}>Done</button>
    </div>
  </div>, document.body)}</span>;
}

/** Starred and tag filters for the left menu. */
export function MarksNav({ filter, setFilter, compact, navCls, starredCount }: {
  filter: string; setFilter: (f: string) => void; compact: boolean; navCls: string; starredCount: number;
}) {
  const tags = allTags(useChatMarks());
  const on = (f: string) => filter === f;
  return <>
    <button type="button" data-nav aria-pressed={on(STARRED_FILTER)} title="Starred" onClick={() => setFilter(STARRED_FILTER)}
      className={`${navCls} ${on(STARRED_FILTER) ? 'bg-[var(--raised)] text-text' : 'text-text-2'}${compact ? ' aw-nav-icon' : ''}`}>
      <Star size={16} />
      {!compact && <>Starred{starredCount > 0 && <span className="ml-auto text-[12px] tabular-nums text-text-3">{starredCount}</span>}</>}
    </button>
    {!compact && tags.length > 0 && <div className="flex flex-wrap gap-1 px-2 pb-1 pt-1.5" aria-label="Tags" role="group">
      {tags.slice(0, 12).map(({ tag, count }) => <TagChip key={tag} tag={tag} count={count} pressed={on(TAG_FILTER + tag)}
        onClick={() => setFilter(on(TAG_FILTER + tag) ? 'all' : TAG_FILTER + tag)} />)}
    </div>}
  </>;
}
