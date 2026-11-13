import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import { leafEase } from './motion';

const menuIn = {
  hidden: { opacity: 0, y: -4, scale: 0.99 },
  shown: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.16, ease: leafEase } },
  exit: { opacity: 0, transition: { duration: 0.12, ease: leafEase } },
};

export type MenuEntry =
  | { heading: string }
  | { value: string; label: string; secondary?: ReactNode; icon?: ReactNode; disabled?: boolean };

export interface MenuProps {
  label: string;
  /** Accessible name on the portaled menu; defaults to `label`. */
  menuLabel?: string;
  title?: string;
  trigger: ReactNode;
  entries: MenuEntry[];
  value?: string;
  onSelect: (value: string) => void;
  disabled?: boolean;
  className?: string;
  width?: number;
  iconOnly?: boolean;
}

type Item = Extract<MenuEntry, { value: string }>;
const isItem = (e: MenuEntry): e is Item => 'value' in e;

export function Menu({ label, menuLabel, title, trigger, entries, value, onSelect, disabled, className = '', width = 260, iconOnly = false }: MenuProps) {
  const menuAria = menuLabel ?? label;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number }>({ left: 0, maxHeight: 320 });
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const reduce = useReducedMotion();
  const id = useId();

  const items = entries.filter(isItem);
  const enabled = items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) btn.current?.focus();
  }, []);

  const openMenu = () => {
    const i = items.findIndex((it) => it.value === value && !it.disabled);
    setActive(i >= 0 ? i : (enabled[0] ?? -1));
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const w = Math.min(width, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    if (below < 220 && above > below) setPos({ left, bottom: window.innerHeight - r.top + 6, maxHeight: Math.min(360, above) });
    else setPos({ left, top: r.bottom + 6, maxHeight: Math.min(360, below) });
  }, [open, width]);

  useEffect(() => {
    if (!open) return;
    if (active >= 0) {
      const el = document.getElementById(`${id}-${active}`);
      el?.scrollIntoView({ block: 'nearest' });
      el?.focus();
    } else list.current?.focus();
  }, [open, active, id]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!list.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    const away = () => setOpen(false);
    document.addEventListener('mousedown', down);
    window.addEventListener('resize', away);
    return () => { document.removeEventListener('mousedown', down); window.removeEventListener('resize', away); };
  }, [open]);

  const choose = (i: number) => {
    const it = items[i];
    if (!it || it.disabled) return;
    onSelect(it.value);
    close(true);
  };

  const step = (dir: 1 | -1) => {
    if (!enabled.length) return;
    const at = enabled.indexOf(active);
    const next = at < 0 ? (dir === 1 ? 0 : enabled.length - 1) : (at + dir + enabled.length) % enabled.length;
    setActive(enabled[next]);
  };

  const tabAway = (back: boolean) => {
    setOpen(false);
    const el = btn.current;
    if (!el) return;
    window.setTimeout(() => {
      const tabbable = Array.from(document.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,[tabindex]'))
        .filter((n) => !(n as HTMLButtonElement).disabled && n.tabIndex >= 0 && n.getClientRects().length);
      const i = tabbable.indexOf(el);
      tabbable[i + (back ? -1 : 1)]?.focus();
    }, 0);
  };

  const onListKey = (e: KeyboardEvent) => {
    const stop = () => { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopPropagation(); };
    if (e.key === 'Escape') { stop(); close(true); }
    else if (e.key === 'Tab') { stop(); tabAway(e.shiftKey); }
    else if (e.key === 'ArrowDown') { stop(); step(1); }
    else if (e.key === 'ArrowUp') { stop(); step(-1); }
    else if (e.key === 'Home') { stop(); if (enabled.length) setActive(enabled[0]); }
    else if (e.key === 'End') { stop(); if (enabled.length) setActive(enabled[enabled.length - 1]); }
    else if (e.key === 'Enter' || e.key === ' ') { stop(); choose(active); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      stop();
      const now = Date.now();
      const t = typed.current;
      t.text = now - t.at > 700 ? e.key.toLowerCase() : t.text + e.key.toLowerCase();
      t.at = now;
      const skip = t.text.length === 1 ? 1 : 0;
      const from = Math.max(enabled.indexOf(active), 0) + skip;
      const order = [...enabled.slice(from), ...enabled.slice(0, from)];
      const hit = order.find((i) => items[i].label.toLowerCase().startsWith(t.text));
      if (hit !== undefined) setActive(hit);
    }
  };

  const onBtnKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openMenu(); }
    else if ((e.key === 'Enter' || e.key === ' ') && !open) { e.preventDefault(); openMenu(); }
  };

  const current = value !== undefined ? items.find((it) => it.value === value)?.label : undefined;
  const buttonLabel = current ? `${label}: ${current}` : label;

  let n = -1;
  return <>
    <button
      ref={btn}
      type="button"
      aria-label={iconOnly || label.includes(', permissions') ? label : buttonLabel}
      title={title ?? buttonLabel}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? `${id}-menu` : undefined}
      disabled={disabled}
      onClick={() => (open ? close(false) : openMenu())}
      onKeyDown={onBtnKey}
      className={iconOnly
        ? `nk-icon-btn${open ? ' is-active' : ''} ${className}`
        : `inline-flex min-h-8 items-center gap-1.5 rounded-[var(--radius-s)] border border-border bg-raised px-2.5 text-[13px] text-text transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-50 ${className}`}
    >
      {trigger}
      {!iconOnly && <ChevronDown size={13} className={`shrink-0 text-text-3 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />}
    </button>
    {createPortal(
      <AnimatePresence>
        {open && (
          <motion.div
            ref={list}
            id={`${id}-menu`}
            role="menu"
            aria-label={menuAria}
            aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
            tabIndex={-1}
            onKeyDown={onListKey}
            variants={reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } } : menuIn}
            initial="hidden"
            animate="shown"
            exit="exit"
            style={{ position: 'fixed', left: pos.left, top: pos.top, bottom: pos.bottom, width, maxWidth: 'calc(100vw - 16px)', maxHeight: pos.maxHeight, zIndex: 1000 }}
            className="glass overflow-y-auto rounded-[var(--radius-s)] border border-border p-1 shadow-xl outline-none"
          >
            {entries.map((en, k) => {
              if (!isItem(en)) return <div key={`h${k}`} role="separator" aria-label={en.heading} className="px-2.5 pb-1 pt-2 text-[12px] font-medium uppercase tracking-wide text-text">{en.heading}</div>;
              const i = ++n;
              const sel = en.value === value;
              const action = en.value.startsWith('__');
              return <div
                key={en.value}
                id={`${id}-${i}`}
                role={action ? 'menuitem' : 'menuitemradio'}
                tabIndex={-1}
                aria-checked={action ? undefined : sel}
                aria-disabled={en.disabled || undefined}
                onMouseMove={() => !en.disabled && setActive(i)}
                onClick={() => choose(i)}
                className={`flex min-h-8 cursor-pointer items-center gap-2.5 rounded-[var(--radius-s)] px-2.5 py-1.5 text-[13px] text-text ${i === active ? 'bg-hover' : ''} ${en.disabled ? 'cursor-default opacity-45' : ''}`}
              >
                {en.icon && <span className="flex shrink-0 items-center" aria-hidden>{en.icon}</span>}
                <span className="min-w-0 flex-1">
                  <span className="block break-words">{en.label}</span>
                  {en.secondary && <span className="block break-words text-[12px] text-text-3">{en.secondary}</span>}
                </span>
                {!action && sel && <Check size={14} className="shrink-0 text-text-2" aria-hidden />}
              </div>;
            })}
          </motion.div>
        )}
      </AnimatePresence>,
      document.body,
    )}
  </>;
}
