import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from '../ui';
import { trapTab } from '../ui/GlassOverlay';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`) : null);
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/** Date picker in the kit look: a field-styled button that opens a glass month grid. Value is YYYY-MM-DD or ''. */
export function DateField({ value, onChange, label, id, placeholder = 'No date', className = '' }: { value: string; onChange: (v: string) => void; label: string; id?: string; placeholder?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const picked = parse(value);
  const [month, setMonth] = useState(() => picked ?? new Date());
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const h = pop.current?.offsetHeight ?? 300;
    setPos({ left: Math.min(r.left, window.innerWidth - 272), top: r.bottom + h + 12 > window.innerHeight ? r.top - h - 6 : r.bottom + 6 });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    // The month grid is portaled outside any sheet, so it moves focus in and keeps Tab inside itself until it closes.
    const day = (q: string) => pop.current?.querySelector<HTMLElement>(q);
    (day('.df-day[aria-pressed="true"]') ?? day('.df-day[data-today]') ?? day('.df-day:not([data-out])'))?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn.current?.focus(); }
      else if (e.key === 'Tab' && pop.current) { e.stopPropagation(); trapTab(e, pop.current); }
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true); };
  }, [open]);

  const pick = (v: string) => { onChange(v); setOpen(false); btn.current?.focus(); };
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const lead = (first.getDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), i - lead + 1));
  const today = iso(new Date());
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));

  return <>
    <button ref={btn} id={id} type="button" aria-label={`${label}: ${picked ? picked.toDateString() : placeholder}`} aria-haspopup="dialog" aria-expanded={open}
      className={`st-input df-field ${className}`} onClick={() => { setMonth(picked ?? new Date()); setOpen(!open); }}>
      <span className={picked ? '' : 'df-empty'}>{picked ? picked.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : placeholder}</span>
      <CalendarDays size={16} aria-hidden />
    </button>
    {open && createPortal(
      <div ref={pop} role="dialog" aria-label={label} className="glass df-pop" style={{ left: pos.left, top: pos.top }}>
        <div className="df-head">
          <IconButton icon={ChevronLeft} label="Previous month" onClick={() => shift(-1)} />
          <span className="df-month">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
          <IconButton icon={ChevronRight} label="Next month" onClick={() => shift(1)} />
        </div>
        <div className="df-grid" role="grid">
          {DAYS.map((d) => <span key={d} className="df-dow" aria-hidden>{d}</span>)}
          {cells.map((d) => {
            const v = iso(d);
            return <button key={v} type="button" className="df-day" aria-pressed={v === value} data-today={v === today || undefined}
              data-out={d.getMonth() !== month.getMonth() || undefined} aria-label={d.toDateString()} onClick={() => pick(v)}>{d.getDate()}</button>;
          })}
        </div>
        <div className="df-foot">
          <button type="button" className="nk-btn nk-btn-ghost" onClick={() => pick(today)}>Today</button>
          {value && <button type="button" className="nk-btn nk-btn-ghost" onClick={() => pick('')}>Clear</button>}
        </div>
      </div>,
      document.body,
    )}
  </>;
}
