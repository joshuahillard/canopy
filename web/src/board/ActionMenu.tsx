import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import { leafIn } from '../ui/motion';

export interface ActionEntry { label: string; icon?: LucideIcon; danger?: boolean; divider?: boolean; hint?: string; onSelect: () => void }

/** Small "..." style action menu: trigger is any node, items run a callback. */
export function ActionMenu({ label, trigger, entries, className = '' }: { label: string; trigger: ReactNode; entries: ActionEntry[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number }>({ left: 0 });
  const btn = useRef<HTMLButtonElement>(null);
  const at = useRef<DOMRect | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const id = useId();
  const width = 232;

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    at.current = r;
    const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom - 12;
    if (below < 200) setPos({ left, bottom: window.innerHeight - r.top + 6 });
    else setPos({ left, top: r.bottom + 6 });
  }, [open]);

  useEffect(() => { if (open) { setActive(0); list.current?.focus(); } }, [open]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!list.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    // The menu is placed once at open, so it closes when a scroll or resize moves its button.
    const scroll = () => {
      const r = btn.current?.getBoundingClientRect(), o = at.current;
      if (r && o && Math.abs(r.left - o.left) <= 1 && Math.abs(r.top - o.top) <= 1) return;
      if (list.current?.contains(document.activeElement)) btn.current?.focus({ preventScroll: true });
      setOpen(false);
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', scroll);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', scroll); };
  }, [open]);

  const choose = (i: number) => { setOpen(false); btn.current?.focus(); entries[i]?.onSelect(); };
  const onKey = (e: KeyboardEvent) => {
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'Escape') { stop(); setOpen(false); btn.current?.focus(); }
    else if (e.key === 'ArrowDown') { stop(); setActive((a) => (a + 1) % entries.length); }
    else if (e.key === 'ArrowUp') { stop(); setActive((a) => (a - 1 + entries.length) % entries.length); }
    else if (e.key === 'Home' || e.key === 'End') { stop(); setActive(e.key === 'Home' ? 0 : entries.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { stop(); choose(active); }
    else if (e.key === 'Tab') setOpen(false);
  };

  return <>
    <button ref={btn} type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? `${id}-menu` : undefined}
      className={`nk-icon-btn ${open ? 'is-active' : ''} ${className}`} onClick={() => setOpen((o) => !o)}>
      {trigger}
    </button>
    {createPortal(
      <AnimatePresence>
        {open && (
          <motion.div ref={list} id={`${id}-menu`} role="menu" aria-label={label} tabIndex={-1} onKeyDown={onKey}
            aria-activedescendant={`${id}-${active}`}
            variants={reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } } : leafIn}
            initial="hidden" animate="shown" exit="exit"
            style={{ position: 'fixed', left: pos.left, top: pos.top, bottom: pos.bottom, width, zIndex: 1000 }}
            className="bd-menu glass rounded-[var(--r-card)] border border-[var(--border-strong)] p-[var(--space-r-2)] shadow-[var(--shadow-2)] outline-none">
            {entries.map((en, i) => (
              <Fragment key={en.label}>
              {en.divider && <div className="my-1 h-px bg-border" role="separator" />}
              <div id={`${id}-${i}`} role="menuitem" tabIndex={-1} onMouseMove={() => setActive(i)} onClick={() => choose(i)}
                className={`st-tab cursor-pointer ${i === active ? 'bg-hover text-text' : ''} ${en.danger ? '!text-[var(--stale)]' : ''}`}>
                <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden>{en.icon && <en.icon size={16} />}</span>
                <span className="min-w-0 flex-1 truncate">{en.label}</span>
                {en.hint && <kbd className="nk-kbd bd-menu-hint" data-hint={en.hint} aria-hidden />}
              </div>
              </Fragment>
            ))}
          </motion.div>
        )}
      </AnimatePresence>,
      document.body,
    )}
  </>;
}
