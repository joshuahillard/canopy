import { useEffect, useRef, useState } from 'react';
import { Check, ListFilter } from 'lucide-react';
import type { SessionStatus } from '../../shared/types';
import { AGE_OPTIONS, DEFAULT_AGE, type AgeId } from './listFilter';

export type Show = 'active' | 'archived' | 'both';
export interface ChatFilter { stages: SessionStatus[]; show: Show }
export const NO_FILTER: ChatFilter = { stages: [], show: 'active' };

const STAGES: { id: SessionStatus; label: string; color: string }[] = [
  { id: 'working', label: 'Working', color: 'var(--working)' },
  { id: 'waiting', label: 'Waiting on you', color: 'var(--waiting)' },
  { id: 'idle', label: 'Idle', color: 'var(--idle)' },
  { id: 'stale', label: 'Stale', color: 'var(--stale)' },
  { id: 'ended', label: 'Ended', color: 'var(--ended)' },
];
const SHOWS: { id: Show; label: string }[] = [
  { id: 'active', label: 'Not archived' },
  { id: 'archived', label: 'Archived' },
  { id: 'both', label: 'Both' },
];

export const filterCount = (f: ChatFilter) => f.stages.length + (f.show === 'active' ? 0 : 1);

const Item = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" role="menuitemcheckbox" aria-checked={on} onClick={onClick}
    className="flex h-8 w-full items-center gap-2 rounded-[var(--radius-s)] px-2 text-left text-[13px] text-text hover:bg-[var(--glass-fill-hover)]">
    <span className="flex w-4 justify-center text-accent-text">{on && <Check size={14} aria-hidden />}</span>
    {children}
  </button>
);

/** The chat list's filter: which stages show, and archived or not. A badge counts the filters in use. */
export function ChatFilterMenu({ value, onChange, age, onAge }: { value: ChatFilter; onChange: (f: ChatFilter) => void; age: AgeId; onAge: (a: AgeId) => void }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState({ left: 0, top: 0 });
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const n = filterCount(value) + (age === DEFAULT_AGE ? 0 : 1);
  const toggle = (id: SessionStatus) => onChange({ ...value, stages: value.stages.includes(id) ? value.stages.filter((s) => s !== id) : [...value.stages, id] });
  return <div ref={root} className="relative">
    <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={n ? `Filter chats, ${n} on` : 'Filter chats'} title="Filter chats"
      ref={btn} onClick={() => { const r = btn.current!.getBoundingClientRect(); setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - 232)), top: r.bottom + 6 }); setOpen((o) => !o); }} className={`nk-icon-btn relative${n || open ? ' is-active' : ''}`} style={{ width: 28, height: 28 }}>
      <ListFilter size={16} aria-hidden />
      {n > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--accent-fill)] px-1 text-[12px] leading-none text-[var(--on-accent)]">{n}</span>}
    </button>
    {open && <div role="menu" aria-label="Filter chats" style={{ left: at.left, top: at.top, boxShadow: 'var(--glass-highlight), var(--shadow-2)' }} className="fixed z-50 w-56 rounded-[var(--radius-m)] border border-border bg-[var(--raised)] p-1.5">
      <p className="px-2 pb-1 pt-1.5 text-[12px] font-medium text-text-2">From</p>
      {AGE_OPTIONS.map((o) => <Item key={o.id} on={age === o.id} onClick={() => onAge(o.id)}>{o.label}</Item>)}
      <div className="my-1.5 border-t border-border" />
      <p className="px-2 pb-1 text-[12px] font-medium text-text-2">Stage</p>
      {STAGES.map((s) => <Item key={s.id} on={value.stages.includes(s.id)} onClick={() => toggle(s.id)}>
        <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.label}
      </Item>)}
      <div className="my-1.5 border-t border-border" />
      <p className="px-2 pb-1 text-[12px] font-medium text-text-2">Show</p>
      {SHOWS.map((s) => <Item key={s.id} on={value.show === s.id} onClick={() => onChange({ ...value, show: s.id })}>{s.label}</Item>)}
      {n > 0 && <><div className="my-1.5 border-t border-border" />
        <button type="button" onClick={() => { onChange(NO_FILTER); onAge(DEFAULT_AGE); }} className="h-8 w-full rounded-[var(--radius-s)] px-2 text-left text-[13px] text-text-2 hover:bg-[var(--glass-fill-hover)] hover:text-text">Clear filters</button></>}
    </div>}
  </div>;
}
