import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, Filter, Save, SlidersHorizontal, User, X } from 'lucide-react';
import { Button, Segmented } from '../ui';
import { Switch } from '../settings/ui';
import type { BoardCfg, Filters, GroupKey, ShownKey, SortKey, View } from './boardCfg';
import { SHOWN_KEYS } from './boardCfg';

const GROUPS: { value: GroupKey; label: string }[] = [
  { value: 'status', label: 'Status' }, { value: 'owner', label: 'Owner' }, { value: 'client', label: 'Client' }, { value: 'type', label: 'Type' }, { value: 'priority', label: 'Priority' },
];
const SORTS: { value: SortKey; label: string }[] = [
  { value: 'manual', label: 'Manual' }, { value: 'due', label: 'Due date' }, { value: 'priority', label: 'Priority' }, { value: 'updated', label: 'Last updated' },
];
const SHOWN_LABEL: Record<ShownKey, string> = { client: 'Client', type: 'Type', priority: 'Priority', health: 'Health', owner: 'Owner', due: 'Due date', size: 'Points', blocked: 'Blocked' };
type ListFilter = 'owner' | 'client' | 'type' | 'priority' | 'health';
const LIST_FILTERS: { key: ListFilter; label: string }[] = [
  { key: 'owner', label: 'Owner' }, { key: 'client', label: 'Client' }, { key: 'type', label: 'Type' }, { key: 'priority', label: 'Priority' }, { key: 'health', label: 'Health' },
];

type FlagKey = 'blocked' | 'overdue' | 'gaps';
const FLAGS: { key: FlagKey; label: string }[] = [{ key: 'blocked', label: 'Blocked' }, { key: 'overdue', label: 'Overdue' }, { key: 'gaps', label: 'Has gaps' }];

export interface ToolbarProps {
  /** Extra filter chips, placed after Me. */
  children?: ReactNode;
  /** The board picker, first in the row. */
  picker?: ReactNode;
  /** The search field, right side of the row. */
  search?: ReactNode;
  cfg: BoardCfg;
  view: View;
  /** The working copy differs from the saved view. */
  modified: boolean;
  values: Record<ListFilter, string[]>;
  onView: (patch: Partial<View>) => void;
  onSwitch: (name: string) => void;
  onSave: (name: string) => void;
  onFields: () => void;
}

interface PopGroup { title?: string; options: { value: string; label: string }[]; checked: (v: string) => boolean; onToggle: (v: string) => void; onClear?: () => void; selected?: number }

/** A button that opens a checkbox list in sections. Closes on outside click or Escape. */
function CheckPop({ label, count, groups }: { label: string; count: number; groups: PopGroup[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  return (
    <div ref={root} className="tb-pop" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); e.preventDefault(); setOpen(false); root.current?.querySelector('button')?.focus(); } }}>
      <Button icon={Filter} className={`tb-ctl ${count ? 'tb-set' : ''}`} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}{count > 0 && <span className="tb-n">{count}</span>}
      </Button>
      {open && (
        <div className="tb-pop-menu glass" role="group" aria-label={label}>
          {groups.filter((g) => g.options.length > 0).map((g, gi) => (
            <div key={g.title ?? gi} role="group" aria-label={g.title} className="tb-grp">
              {g.title && <div className="tb-grp-h">{g.title}{g.onClear && !!g.selected && <Button variant="ghost" className="tb-opt-clear" onClick={g.onClear}>Clear</Button>}</div>}
              {g.options.map((o) => (
                <label key={o.value} className="st-tab tb-opt">
                  <span className="truncate">{o.label}</span>
                  <Switch on={g.checked(o.value)} label={o.label} onChange={() => g.onToggle(o.value)} />
                </label>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export interface PopRow { kind: 'radio' | 'check' | 'action'; label: string; on?: boolean; icon?: ReactNode; href?: string; onPick?: () => void }
export interface PopSection { title?: string; rows: PopRow[]; keepOpen?: boolean }

/** A kit Button that opens a glass menu of rows (radio, check or action) in titled sections. Closes on outside click or Escape; arrow keys move between rows. */
export function PopMenu({ label, icon, align = 'left', sections, badge, compact }: { label: string; icon: ReactNode; align?: 'left' | 'right'; sections: PopSection[]; badge?: number; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    root.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && open) { e.stopPropagation(); e.preventDefault(); setOpen(false); root.current?.querySelector('button')?.focus(); return; }
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!d || !open) return;
    e.preventDefault();
    const items = [...root.current!.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + d + items.length) % items.length]?.focus();
  };
  return (
    <div ref={root} className="tb-pop" onKeyDown={key}>
      <Button className="tb-ctl" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {icon}{!compact && label}{!!badge && <span className="tb-n">{badge}</span>}
      </Button>
      {open && (
        <div className={`tb-pop-menu glass ${align === 'right' ? 'is-right' : ''}`} role="menu" aria-label={label}>
          {sections.map((g, gi) => (
            <div key={g.title ?? gi} role="group" aria-label={g.title} className="tb-grp">
              {g.title && <div className="tb-grp-h">{g.title}</div>}
              {g.rows.map((r) => {
                const inner = <>
                  <span className="tb-ico">{r.kind === 'action' ? r.icon : r.on ? <Check size={14} aria-hidden /> : null}</span>
                  <span className="truncate">{r.label}</span>
                </>;
                const role = r.kind === 'radio' ? 'menuitemradio' : r.kind === 'check' ? 'menuitemcheckbox' : 'menuitem';
                return r.href
                  ? <a key={r.label} role={role} className="st-tab tb-opt" href={r.href} tabIndex={-1} onClick={() => setOpen(false)}>{inner}</a>
                  : <button key={r.label} type="button" role={role} aria-checked={r.kind === 'action' ? undefined : !!r.on} className="st-tab tb-opt" tabIndex={-1}
                    onClick={() => { r.onPick?.(); if (!g.keepOpen && r.kind !== 'check') setOpen(false); }}>{inner}</button>;
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Toolbar(p: ToolbarProps) {
  const { view, cfg } = p;
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const f = view.filters;
  const setFilters = (patch: Partial<Filters>) => p.onView({ filters: { ...f, ...patch } });
  const toggleIn = (key: ListFilter, v: string) => setFilters({ [key]: f[key].includes(v) ? f[key].filter((x) => x !== v) : [...f[key], v] } as Partial<Filters>);
  const filterCount = LIST_FILTERS.reduce((n, x) => n + f[x.key].length, 0) + FLAGS.filter((x) => f[x.key]).length;
  const anyFilter = LIST_FILTERS.some((x) => f[x.key].length) || f.blocked || f.overdue || f.gaps || view.me;
  const clearAll = () => p.onView({ filters: { owner: [], client: [], type: [], priority: [], health: [], blocked: false, overdue: false, gaps: false }, me: false });
  const startSave = () => { setName(view.name); setNaming(true); };
  const finishSave = () => { const n = name.trim(); setNaming(false); if (n) p.onSave(n); };
  const radios = (cur: string | null, pick: (v: string) => void, opts: { value: string; label: string }[]): PopRow[] => opts.map((o) => ({ kind: 'radio', label: o.label, on: (cur ?? '') === o.value, onPick: () => pick(o.value) }));
  const laneOpts = [{ value: '', label: 'None' }, ...GROUPS.filter((g) => g.value !== view.groupBy && g.value !== 'status')];

  return (
    <div className="tb" role="toolbar" aria-label="Board view controls">
      <div className="tb-row">
        {p.picker}
        <span className="tb-sep" aria-hidden />
        {cfg.views.length > 1 && <>
          <div className="tb-tabs">
            <Segmented label="Saved views" value={cfg.view} onChange={p.onSwitch} options={cfg.views.map((v) => ({ value: v.name, label: v.name }))} />
          </div>
          <span className="tb-sep" aria-hidden />
        </>}
        <div className="tb-chips" role="search" aria-label="Filters">
          <CheckPop label="Filters" count={filterCount} groups={[
            ...LIST_FILTERS.map((x) => ({ title: x.label, options: p.values[x.key].map((v) => ({ value: v, label: v })), selected: f[x.key].length,
              checked: (v: string) => f[x.key].includes(v), onToggle: (v: string) => toggleIn(x.key, v), onClear: () => setFilters({ [x.key]: [] } as Partial<Filters>) })),
            { title: 'Show only', options: FLAGS.map((x) => ({ value: x.key, label: x.label })), checked: (v: string) => f[v as FlagKey], onToggle: (v: string) => setFilters({ [v]: !f[v as FlagKey] } as Partial<Filters>) },
          ]} />
          {cfg.me && <Button icon={User} className={`tb-ctl ${view.me ? 'tb-set' : ''}`} aria-pressed={view.me}
            title={`Show only cards owned by ${cfg.me}`} onClick={() => p.onView({ me: !view.me })}>Me{view.me && <X size={14} aria-hidden />}</Button>}
          {p.children}
          {anyFilter && <Button variant="ghost" className="tb-ctl" onClick={clearAll}>Clear all</Button>}
        </div>
        <span className="tb-grow" />
        {p.search}
        <PopMenu label="View" align="right" icon={<SlidersHorizontal size={14} aria-hidden />} sections={[
          { title: 'Group by', rows: radios(view.groupBy, (v) => p.onView({ groupBy: v as GroupKey, swimlane: view.swimlane === v ? null : view.swimlane }), GROUPS) },
          { title: 'Lanes', rows: radios(view.swimlane, (v) => p.onView({ swimlane: v ? (v as GroupKey) : null }), laneOpts) },
          { title: 'Sort by', rows: radios(view.sort, (v) => p.onView({ sort: v as SortKey }), SORTS) },
          { title: 'Fields shown', keepOpen: true, rows: SHOWN_KEYS.map((k) => ({ kind: 'check' as const, label: SHOWN_LABEL[k], on: view.shown.includes(k),
            onPick: () => p.onView({ shown: view.shown.includes(k) ? view.shown.filter((x) => x !== k) : SHOWN_KEYS.filter((x) => x === k || view.shown.includes(x)) }) })) },
          { rows: [{ kind: 'action', label: 'Board fields', icon: <SlidersHorizontal size={14} aria-hidden />, onPick: p.onFields }] },
        ]} />
        <div className="tb-save">
        {p.modified && <span className="tb-dot" title="Unsaved changes" role="img" aria-label="unsaved changes" />}
        {naming ? (
          <form className="tb-name" onSubmit={(e) => { e.preventDefault(); finishSave(); }}>
            <input className="st-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-label="View name" placeholder="View name"
              onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(false); } }} />
            <Button type="submit" variant="primary" className="tb-ctl" disabled={!name.trim()}>Save</Button>
          </form>
        ) : <Button icon={Save} className="tb-ctl" onClick={startSave}>Save view</Button>}
        </div>
      </div>
    </div>
  );
}
