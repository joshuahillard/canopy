import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ListFilter } from 'lucide-react';
import type { SessionStatus } from '../../shared/types';
import { BodyPortal } from './ui';

export type Show = 'active' | 'archived' | 'both';
/** everywhere: also list chats Canopy did not start (terminal, jobs, cloud); off by default. */
export interface ChatFilter { stages: SessionStatus[]; show: Show; tags: string[]; logins: string[]; everywhere: boolean }
export const NO_FILTER: ChatFilter = { stages: [], show: 'active', tags: [], logins: [], everywhere: false };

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

export const filterCount = (f: ChatFilter) => f.stages.length + f.tags.length + f.logins.length + (f.show === 'active' ? 0 : 1) + (f.everywhere ? 1 : 0);

/** Recents lists chats Canopy started; chats from the terminal, jobs or cloud join only with the Everywhere filter, when pinned, or when open. */
export const fromHere = (r: { live?: unknown; key: string }, f: ChatFilter, keep: (key: string) => boolean) => f.everywhere || !!r.live || keep(r.key);

/** Tags on chats today plus any saved selection, so a stale tag can still be cleared. */
export function filterTagChoices(tags: { tag: string; count: number }[], selected: string[]) {
  const by = new Map(tags.map((t) => [t.tag, t.count]));
  const all = new Set([...tags.map((t) => t.tag), ...selected]);
  return [...all].sort((a, b) => a.localeCompare(b)).map((tag) => ({ tag, count: by.get(tag) ?? 0 }));
}

/** Login tags on chats today, with counts, for the Login section. */
export function loginChoices(tagOf: (r: { account?: string | null }) => string | null, rows: { account?: string | null }[]) {
  const counts = new Map<string, number>();
  for (const r of rows) { const t = tagOf(r); if (t) counts.set(t, (counts.get(t) ?? 0) + 1); }
  return [...counts].map(([tag, count]) => ({ tag, count }));
}

/** Rows whose login tag is one of the chosen ones; no choice keeps every row. */
export const filterByLogin = <T extends { account?: string | null }>(rows: T[], logins: string[], tagOf: (r: T) => string | null): T[] =>
  logins.length ? rows.filter((r) => { const t = tagOf(r); return !!t && logins.includes(t); }) : rows;

const Item = ({ on, onClick, children, ...rest }: { on: boolean; onClick: () => void; children: React.ReactNode } & Record<`data-${string}`, string>) => (
  <button type="button" role="menuitemcheckbox" aria-checked={on} onClick={onClick} {...rest}
    className="flex h-8 w-full items-center gap-2 rounded-[var(--radius-s)] px-2 text-left text-[13px] text-text hover:bg-[var(--glass-fill-hover)]">
    <span className="flex w-4 justify-center text-accent-text">{on && <Check size={14} aria-hidden />}</span>
    {children}
  </button>
);

/** The chat list's filter: which stages show, and archived or not. A badge counts the filters in use. */
export function ChatFilterMenu({ value, onChange, tags = [], logins = [] }: { value: ChatFilter; onChange: (f: ChatFilter) => void; tags?: { tag: string; count: number }[]; logins?: { tag: string; count: number }[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // Fixed under the trigger, clamped 8px inside the viewport, above it when there is no room below.
  useLayoutEffect(() => {
    const el = menu.current, a = root.current?.getBoundingClientRect();
    if (!open || !el || !a) return;
    const below = innerHeight - a.bottom - 14, above = a.top - 14;
    const up = below < Math.min(el.scrollHeight, 448) && above > below;
    el.style.left = `${Math.max(8, Math.min(a.left, innerWidth - el.offsetWidth - 8))}px`;
    el.style.maxHeight = `${Math.max(96, Math.min(448, up ? above : below))}px`;
    if (up) { el.style.top = ''; el.style.bottom = `${innerHeight - a.top + 6}px`; } else { el.style.bottom = ''; el.style.top = `${a.bottom + 6}px`; }
  }, [open, tags.length, logins.length, value]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { const t = e.target as Node; if (!root.current?.contains(t) && !menu.current?.contains(t)) setOpen(false); };
    menu.current?.querySelector<HTMLElement>('[role^=menuitem]')?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); root.current?.querySelector('button')?.focus(); return; }
      const items = [...(menu.current?.querySelectorAll<HTMLElement>('button') ?? [])];
      const at = items.indexOf(document.activeElement as HTMLElement);
      if (at < 0 || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const n = filterCount(value);
  const tagRows = filterTagChoices(tags, value.tags);
  const loginRows = filterTagChoices(logins, value.logins);
  const toggle = (id: SessionStatus) => onChange({ ...value, stages: value.stages.includes(id) ? value.stages.filter((s) => s !== id) : [...value.stages, id] });
  const toggleTag = (tag: string) => onChange({ ...value, tags: value.tags.includes(tag) ? value.tags.filter((t) => t !== tag) : [...value.tags, tag] });
  const toggleLogin = (tag: string) => onChange({ ...value, logins: value.logins.includes(tag) ? value.logins.filter((t) => t !== tag) : [...value.logins, tag] });
  return <div ref={root} className="relative shrink-0">
    <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={n ? `Filter chats, ${n} on` : 'Filter chats'} title="Filter chats"
      onClick={() => setOpen((o) => !o)} className={`nk-icon-btn relative${n || open ? ' is-active' : ''}`}>
      <ListFilter size={16} aria-hidden />
      {n > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--accent-fill)] px-[3px] text-[length:var(--fs-floor)] font-semibold leading-none tabular-nums text-[var(--on-accent)]">{n}</span>}
    </button>
    {open && <BodyPortal><div ref={menu} role="menu" aria-label="Filter chats" className="cg-glass-sm fixed z-50 w-56 overflow-y-auto rounded-[var(--radius-m)] p-1.5">
      <p className="px-2 pb-1 pt-1.5 text-[12px] font-medium text-text-2">Stage</p>
      {STAGES.map((s) => <Item key={s.id} on={value.stages.includes(s.id)} onClick={() => toggle(s.id)}>
        <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.label}
      </Item>)}
      {tagRows.length > 0 && <>
        <div className="my-1.5 border-t border-border" />
        <p className="px-2 pb-1 text-[12px] font-medium text-text-2">Tags</p>
        {tagRows.map(({ tag, count }) => <Item key={tag} on={value.tags.includes(tag)} onClick={() => toggleTag(tag)}>#{tag}<span className="ml-auto tabular-nums text-text-3">{count}</span></Item>)}
      </>}
      {loginRows.length > 0 && <>
        <div className="my-1.5 border-t border-border" />
        <p className="px-2 pb-1 text-[length:var(--fs-meta)] font-medium text-text-2">Login</p>
        {loginRows.map(({ tag, count }) => <Item key={tag} on={value.logins.includes(tag)} onClick={() => toggleLogin(tag)} data-login-filter={tag}>#{tag}<span className="ml-auto tabular-nums text-text-3">{count}</span></Item>)}
      </>}
      <div className="my-1.5 border-t border-border" />
      <p className="px-2 pb-1 text-[length:var(--fs-meta)] font-medium text-text-2">From</p>
      <Item on={!value.everywhere} onClick={() => onChange({ ...value, everywhere: false })}>Canopy</Item>
      <Item on={value.everywhere} onClick={() => onChange({ ...value, everywhere: true })}>Everywhere<span className="ml-auto text-text-3">terminal, jobs, cloud</span></Item>
      <div className="my-1.5 border-t border-border" />
      <p className="px-2 pb-1 text-[12px] font-medium text-text-2">Show</p>
      {SHOWS.map((s) => <Item key={s.id} on={value.show === s.id} onClick={() => onChange({ ...value, show: s.id })}>{s.label}</Item>)}
      {n > 0 && <><div className="my-1.5 border-t border-border" />
        <button type="button" onClick={() => onChange(NO_FILTER)} className="h-8 w-full rounded-[var(--radius-s)] px-2 text-left text-[13px] text-text-2 hover:bg-[var(--glass-fill-hover)] hover:text-text">Clear filters</button></>}
    </div></BodyPortal>}
  </div>;
}
