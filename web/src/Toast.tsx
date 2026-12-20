import { useEffect, useRef } from 'react';
import { BodyPortal } from './ui/BodyPortal';

export interface ToastMessage { id: number; text: string; undo?: () => void; ms?: number }

/** A short note at the bottom center. It announces politely, can carry one Undo button, and closes itself.
 *  Escape closes it when focus is inside; a timer is paused while the pointer or focus is on it. */
export function Toast({ toast, onClose }: { toast: ToastMessage; onClose: () => void }) {
  const close = useRef(onClose);
  close.current = onClose;
  const hold = useRef(false);
  useEffect(() => {
    const ms = toast.ms ?? (toast.undo ? 8000 : 6000);
    let left = ms;
    let last = Date.now();
    const t = setInterval(() => {
      const n = Date.now();
      if (!hold.current) left -= n - last;
      last = n;
      if (left <= 0) close.current();
    }, 250);
    return () => clearInterval(t);
  }, [toast.id, toast.ms, toast.undo]);
  return (
    <BodyPortal>
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => { hold.current = true; }}
      onMouseLeave={() => { hold.current = false; }}
      onFocus={() => { hold.current = true; }}
      onBlur={() => { hold.current = false; }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } }}
      className="cg-glass-sm fixed bottom-12 left-1/2 z-[80] flex w-max max-w-[min(360px,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-[var(--radius-m)] px-3 py-2 text-[13px] text-text"
    >
      <span className="min-w-0 break-words">{toast.text}</span>
      {toast.undo && (
        <button type="button" onClick={() => { toast.undo?.(); close.current(); }}
          className="shrink-0 rounded-[var(--radius-s)] px-2 py-1 text-[13px] font-semibold text-[var(--accent-text)] hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-text)]">
          Undo
        </button>
      )}
    </div>
    </BodyPortal>
  );
}
