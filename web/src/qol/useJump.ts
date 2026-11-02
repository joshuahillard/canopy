import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { JUMP_EVENT, pickRow, takeJump, type JumpTarget } from './search';

const HIGHLIGHT = 'canopy-search';
let clearTimer: ReturnType<typeof setTimeout> | undefined;

/** Mark every term inside the element with the CSS Custom Highlight API, so the markdown DOM is untouched. */
function highlightTerms(element: HTMLElement, q: string) {
  const registry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
  const HighlightCtor = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (!registry || !HighlightCtor) return;
  const terms = q.toLowerCase().split(/\s+/).filter((t) => t.length > 1);
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.toLowerCase() ?? '';
    for (const term of terms) {
      for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term, i + term.length)) {
        const range = new Range();
        range.setStart(node, i);
        range.setEnd(node, i + term.length);
        ranges.push(range);
      }
    }
  }
  registry.set(HIGHLIGHT, new HighlightCtor(...ranges));
  clearTimeout(clearTimer);
  clearTimer = setTimeout(() => registry.delete(HIGHLIGHT), 8000);
}

type MessageLike = { kind: string; key: string; ts?: string; text?: string };

/** Scroll to the message a transcript search picked, once its history has loaded. */
export function useMessageJump({ sessionKeys, rows, loading, scroller, onReveal, reduced, hasEarlier, loadEarlier }: {
  sessionKeys: (string | undefined)[]; rows: MessageLike[]; loading: boolean; scroller: RefObject<HTMLDivElement | null>; onReveal: () => void; reduced: boolean;
  hasEarlier: boolean; loadEarlier: () => Promise<void>;
}) {
  const [target, setTarget] = useState<JumpTarget | null>(null);
  useEffect(() => {
    const take = () => {
      const next = takeJump(sessionKeys);
      if (!next) return;
      onReveal();
      setTarget(next);
    };
    take();
    window.addEventListener(JUMP_EVENT, take);
    return () => window.removeEventListener(JUMP_EVENT, take);
  }, [sessionKeys.join('|')]);
  useLayoutEffect(() => {
    if (!target || loading) return;
    if (target.agentId) {
      // Subagent messages are not in the parent history; land on the dispatch line instead.
      setTarget(null);
      window.dispatchEvent(new CustomEvent('canopy:show-agent', { detail: { agentId: target.agentId, sessionKey: target.sessionKey } }));
      return;
    }
    const messages = rows.filter((r): r is MessageLike & { text: string } => r.kind === 'message' && typeof r.text === 'string');
    // A hit older than everything loaded lives in earlier history; page back before matching a repeat of the words.
    const earliest = messages.find((m) => m.ts)?.ts;
    if (hasEarlier && earliest && Date.parse(earliest) > Date.parse(target.ts)) { void loadEarlier(); return; }
    const row = pickRow(messages, target);
    if (!row && hasEarlier) { void loadEarlier(); return; }
    setTarget(null);
    if (!row) return;
    const element = scroller.current?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(row.key)}"]`);
    if (!element) return;
    element.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' });
    element.classList.remove('aw-jump-flash');
    void element.offsetWidth;
    element.classList.add('aw-jump-flash');
    highlightTerms(element, target.q);
  }, [target, loading, rows, reduced, hasEarlier]);
}
