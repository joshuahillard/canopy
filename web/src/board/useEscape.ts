import { useEffect, useRef, type RefObject } from 'react';

/** Escape on a focused field. The app shortcut layer swallows Escape at window capture, so listen there too. */
export function useEscape(el: RefObject<HTMLElement | null>, active: boolean, onEscape: () => void) {
  const fn = useRef(onEscape);
  fn.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && el.current && document.activeElement === el.current) fn.current(); };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active, el]);
}
