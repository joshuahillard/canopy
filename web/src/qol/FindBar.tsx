import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { IconButton } from '../ui';

type Registry = Map<string, unknown>;
type HighlightCtor = new (...ranges: Range[]) => unknown;
const registry = () => (CSS as unknown as { highlights?: Registry }).highlights;
const Highlight = () => (window as unknown as { Highlight?: HighlightCtor }).Highlight;

/** Every case-insensitive occurrence of q in the text under root, in document order. */
/** Lowercase one character at a time and keep any that change length (İ becomes two), so indexes stay valid. */
const fold = (t: string) => [...t].map((c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; }).join('');

function findRanges(root: HTMLElement, q: string): Range[] {
  const needle = fold(q);
  const out: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('.sr-only,[aria-hidden="true"],button svg') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = fold(node.textContent ?? '');
    for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) {
      const r = new Range();
      r.setStart(node, i);
      r.setEnd(node, i + needle.length);
      out.push(r);
    }
  }
  return out;
}

/**
 * Find in this chat. It searches the whole rendered conversation (the chat shows every turn while
 * it is open), marks all matches, and steps through them with Enter and Shift+Enter.
 */
export function FindBar({ scroller, onClose, version, reduced }: { scroller: RefObject<HTMLDivElement | null>; onClose: () => void; version: unknown; reduced: boolean }) {
  const [q, setQ] = useState('');
  const [ranges, setRanges] = useState<Range[]>([]);
  const [current, setCurrent] = useState(0);
  // Scroll only when Josh moves through matches or edits the query, not when new turns re-render the chat.
  const scrollWanted = useRef(true);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  useEffect(() => () => { registry()?.delete('canopy-find'); registry()?.delete('canopy-find-current'); }, []);
  useLayoutEffect(() => {
    const root = scroller.current;
    const found = root && q.trim().length > 0 ? findRanges(root, q.trim()) : [];
    setRanges(found);
    setCurrent((c) => Math.min(c, Math.max(0, found.length - 1)));
  }, [q, version, scroller]);
  useEffect(() => {
    const reg = registry();
    const H = Highlight();
    if (!reg || !H) return;
    reg.set('canopy-find', new H(...ranges));
    if (ranges[current]) {
      reg.set('canopy-find-current', new H(ranges[current]));
      if (!scrollWanted.current) return;
      scrollWanted.current = false;
      const box = ranges[current].getBoundingClientRect();
      const view = scroller.current?.getBoundingClientRect();
      // The bar covers the top 56 px of the conversation, so a match there counts as hidden.
      if (view && (box.top < view.top + 64 || box.bottom > view.bottom - 40)) {
        scroller.current!.scrollBy({ top: box.top - view.top - view.height / 2, behavior: reduced ? 'auto' : 'smooth' });
      }
    } else reg.delete('canopy-find-current');
  }, [ranges, current, reduced, scroller]);
  const step = (d: number) => { if (ranges.length) { scrollWanted.current = true; setCurrent((c) => (c + d + ranges.length) % ranges.length); } };
  return <div role="search" aria-label="Find in this chat" className="aw-findbar">
    <input ref={input} value={q} onChange={(e) => { scrollWanted.current = true; setQ(e.target.value); setCurrent(0); }} placeholder="Find in this chat" aria-label="Find in this chat"
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
      }}
      className="min-w-0 flex-1 bg-transparent text-[14px] text-text outline-none placeholder:text-text-3" />
    <span role="status" className="shrink-0 pl-2 pr-1 text-[12.5px] tabular-nums text-text-2">{q.trim() ? (ranges.length ? `${current + 1} of ${ranges.length}` : 'No matches') : ''}</span>
    <IconButton icon={ChevronUp} label="Previous match (Shift+Enter)" disabled={!ranges.length} onClick={() => step(-1)} />
    <IconButton icon={ChevronDown} label="Next match (Enter)" disabled={!ranges.length} onClick={() => step(1)} />
    <IconButton icon={X} label="Close find (Esc)" onClick={onClose} />
  </div>;
}
