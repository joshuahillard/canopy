import { useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { composing } from '../shortcuts';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export interface GlassOverlayProps {
  open: boolean;
  onClose: () => void;
  className?: string;
  children?: ReactNode;
  labelledBy?: string;
  label?: string;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Keeps Tab and Shift+Tab inside a modal: from either end, or from outside it, focus wraps to the other end. */
export function trapTab(e: KeyboardEvent | ReactKeyboardEvent, box: HTMLElement) {
  if (e.key !== 'Tab') return;
  const els = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
  if (els.length === 0) { e.preventDefault(); return; }
  const first = els[0];
  const last = els[els.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === box || !box.contains(active))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (active === last || !box.contains(active))) { e.preventDefault(); first.focus(); }
}

// Open overlays, newest last: only the top one answers keys, and #root stays inert until the last one closes.
const stack: object[] = [];

export function GlassOverlay({ open, onClose, className = '', children, labelledBy, label }: GlassOverlayProps) {
  const still = useReducedMotion();
  const dialog = useRef<HTMLDivElement>(null);
  // Callers often pass a fresh onClose each render; keep it in a ref so focus and inert do not reset every render.
  const close = useRef(onClose);
  close.current = onClose;
  // A layout effect, so Escape and the Tab trap work from the first frame the dialog is on screen.
  useLayoutEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const root = document.getElementById('root');
    const me = {};
    stack.push(me);
    root?.setAttribute('inert', '');
    // Focus left under the now inert #root (an opener on a page, or a palette that just closed) moves into the dialog.
    const raf = requestAnimationFrame(() => { const d = dialog.current; if (d && !d.contains(document.activeElement)) d.querySelector<HTMLElement>(FOCUSABLE)?.focus(); });
    const h = (e: KeyboardEvent) => {
      if (stack.at(-1) !== me) return;
      if (e.key === 'Escape') { if (!composing(e)) close.current(); return; }
      if (dialog.current) trapTab(e, dialog.current);
    };
    window.addEventListener('keydown', h);
    return () => {
      window.removeEventListener('keydown', h);
      cancelAnimationFrame(raf);
      stack.splice(stack.indexOf(me), 1);
      if (!stack.length) root?.removeAttribute('inert');
      if (prev && document.contains(prev)) prev.focus();
    };
  }, [open]);
  const y = still ? 0 : -4;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="nk-scrim"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onMouseDown={onClose}
        >
          <motion.div
            ref={dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby={labelledBy}
            aria-label={label}
            className={`glass nk-overlay ${className}`}
            initial={{ opacity: 0, y }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y }}
            transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
