import { useEffect, useRef, useState } from 'react';
import { Check, SlidersHorizontal } from 'lucide-react';
import { RANGE_LABEL, type UsageRange } from './usageMath';

const HEADER_RANGES: UsageRange[] = ['today', 'days7', 'days30', 'all'];

/** Today, 7 days, 30 days, All time. Nothing is selected while widgets hold mixed ranges. */
export function RangeSegment({ value, onChange }: { value: UsageRange | null; onChange: (r: UsageRange) => void }) {
  return (
    <span className="dg-seg hm-range-seg" role="radiogroup" aria-label="Range for all widgets"
      title="Sets the range of every widget that has one. Change one widget in Edit dashboard.">
      {HEADER_RANGES.map((r) => (
        <button key={r} type="button" role="radio" aria-checked={value === r} className={value === r ? 'is-on' : ''} onClick={() => onChange(r)}>{RANGE_LABEL[r]}</button>
      ))}
    </span>
  );
}

type MenuProps = { names: string[]; active: string; onPick: (name: string) => void; onEdit?: () => void; label: string };

/** A popover of layouts to pick from, with Edit dashboard at the end. The trigger is an icon button, or a text button while editing. */
export function LayoutMenu({ names, active, onPick, onEdit, label }: MenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const items = () => Array.from(root.current?.querySelectorAll<HTMLElement>('.hm-menu-pop button') ?? []);
    (items().find((b) => b.getAttribute('aria-checked') === 'true') ?? items()[0])?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); root.current?.querySelector('button')?.focus(); return; }
      if (e.key === 'Tab') { setOpen(false); root.current?.querySelector('button')?.focus(); return; }
      const list = items();
      const at = list.indexOf(document.activeElement as HTMLElement);
      const to = e.key === 'ArrowDown' ? (at + 1) % list.length : e.key === 'ArrowUp' ? (at <= 0 ? list.length - 1 : at - 1)
        : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : -1;
      if (to < 0) return;
      e.preventDefault();
      list[to]?.focus();
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  const icon = Boolean(onEdit);
  return (
    <span className="hm-menu" ref={root}>
      <button type="button" className={icon ? 'hm-menu-icon' : 'hm-menu-text'} aria-haspopup="menu" aria-expanded={open}
        aria-label={icon ? label : undefined} title={icon ? label : undefined} onClick={() => setOpen((o) => !o)}>
        {icon ? <SlidersHorizontal size={16} aria-hidden /> : <>{label}: {active}</>}
      </button>
      {open && (
        <div className="hm-menu-pop" role="menu" aria-label="Layouts">
          {names.map((n) => (
            <button key={n} type="button" role="menuitemradio" aria-checked={n === active} onClick={() => { onPick(n); setOpen(false); root.current?.querySelector('button')?.focus(); }}>
              <span className="hm-menu-check">{n === active && <Check size={14} aria-hidden />}</span>{n}
            </button>
          ))}
          {onEdit && <button type="button" role="menuitem" className="hm-menu-edit" onClick={() => { setOpen(false); onEdit(); }}>Edit dashboard</button>}
        </div>
      )}
    </span>
  );
}
