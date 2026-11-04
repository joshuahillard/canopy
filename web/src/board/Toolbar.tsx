import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bell, ChevronDown, Columns3, Filter, Plus, Save, Settings2, User } from 'lucide-react';
import { Button } from '../ui/buttons';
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
  /** Search and extra filters, placed in the controls row. */
  children?: ReactNode;
  /** The search field, first in the controls row so it shares the page's left edge. */
  search?: ReactNode;
  cfg: BoardCfg;
  view: View;
  /** The working copy differs from the saved view. */
  modified: boolean;
  values: Record<ListFilter, string[]>;
  issues: number;
  attention: boolean;
  onView: (patch: Partial<View>) => void;
  onSwitch: (name: string) => void;
  onSave: (name: string) => void;
  onAttention: () => void;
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
      <button type="button" className={`tb-chip ${count ? 'is-set' : ''}`} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="tb-ico"><Filter size={14} aria-hidden /></span>{label}{count > 0 && <span className="tb-n">{count}</span>}<span className="tb-ico tb-caret"><ChevronDown size={14} aria-hidden /></span>
      </button>
      {open && (
        <div className="tb-pop-menu glass" role="group" aria-label={label}>
          {groups.map((g, gi) => (
            <div key={g.title ?? gi} role="group" aria-label={g.title} className="tb-grp">
              {g.title && <div className="tb-grp-h">{g.title}{g.onClear && !!g.selected && <button type="button" className="tb-opt-clear" onClick={g.onClear}>Clear</button>}</div>}
              {g.options.length === 0 && <div className="tb-empty">Nothing to pick yet</div>}
              {g.options.map((o) => (
                <label key={o.value} className="tb-opt">
                  <input type="checkbox" checked={g.checked(o.value)} onChange={() => g.onToggle(o.value)} />
                  <span className="truncate">{o.label}</span>
                </label>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <label className="tb-field"><span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>
    </label>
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

  return (
    <div className="tb" role="toolbar" aria-label="Board view controls">
      <div className="tb-row">
        <div className="tb-tabs" role="tablist" aria-label="Saved views">
          {cfg.views.map((v) => (
            <button key={v.name} type="button" role="tab" className="tb-tab" aria-selected={v.name === cfg.view} onClick={() => p.onSwitch(v.name)}>
              <span className="tb-ico"><Columns3 size={14} aria-hidden /></span>{v.name}{v.name === cfg.view && p.modified && <span className="tb-dot" title="Unsaved changes" aria-label="unsaved changes" />}
            </button>
          ))}
          {naming ? (
            <form className="tb-name" onSubmit={(e) => { e.preventDefault(); finishSave(); }}>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-label="View name" placeholder="View name"
                onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(false); } }} />
              <Button type="submit" variant="primary" disabled={!name.trim()}>Save</Button>
            </form>
          ) : <button type="button" className="tb-chip tb-chip-save" onClick={startSave}><span className="tb-ico"><Save size={14} aria-hidden /></span>Save view</button>}
        </div>
        <div className="tb-right">
          <button type="button" className={`tb-chip ${p.attention ? 'is-set' : ''}`} aria-pressed={p.attention} onClick={p.onAttention}>
            <span className="tb-ico"><Bell size={14} aria-hidden /></span>Attention{p.issues > 0 && <><span className="tb-attn-dot" aria-hidden /><span className="tb-n">{p.issues}</span></>}
          </button>
          <Button icon={Settings2} onClick={p.onFields}>Board fields</Button>
        </div>
      </div>
      <div className="tb-row bd-filters" role="search">
        {p.search}
        <Select label="Group" value={view.groupBy} onChange={(v) => p.onView({ groupBy: v as GroupKey, swimlane: view.swimlane === v ? null : view.swimlane })}>
          {GROUPS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
        </Select>
        <Select label="Lanes" value={view.swimlane ?? ''} onChange={(v) => p.onView({ swimlane: v ? (v as GroupKey) : null })}>
          <option value="">None</option>
          {GROUPS.filter((g) => g.value !== view.groupBy && g.value !== 'status').map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
        </Select>
        <Select label="Sort" value={view.sort} onChange={(v) => p.onView({ sort: v as SortKey })}>
          {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
        <span className="tb-sep" aria-hidden />
        <CheckPop label="Filters" count={filterCount} groups={[
          ...LIST_FILTERS.map((x) => ({ title: x.label, options: p.values[x.key].map((v) => ({ value: v, label: v })), selected: f[x.key].length,
            checked: (v: string) => f[x.key].includes(v), onToggle: (v: string) => toggleIn(x.key, v), onClear: () => setFilters({ [x.key]: [] } as Partial<Filters>) })),
          { title: 'Show only', options: FLAGS.map((x) => ({ value: x.key, label: x.label })), checked: (v: string) => f[v as FlagKey], onToggle: (v: string) => setFilters({ [v]: !f[v as FlagKey] } as Partial<Filters>) },
        ]} />
        <button type="button" className={`tb-chip ${view.me ? 'is-set' : ''}`} aria-pressed={view.me} disabled={!cfg.me}
          title={cfg.me ? `Show only cards owned by ${cfg.me}` : 'Set your name in Board fields to use Me mode'} onClick={() => p.onView({ me: !view.me })}>
          <span className="tb-ico"><User size={14} aria-hidden /></span>Me
        </button>
        {anyFilter && <Button variant="ghost" onClick={clearAll}>Clear all</Button>}
        {p.children}
        <span className="tb-grow" />
        <CheckPop label="Fields shown" count={0} groups={[{ options: SHOWN_KEYS.map((k) => ({ value: k, label: SHOWN_LABEL[k] })),
          checked: (v) => view.shown.includes(v as ShownKey), onToggle: (v) => p.onView({ shown: view.shown.includes(v as ShownKey) ? view.shown.filter((x) => x !== v) : SHOWN_KEYS.filter((k) => k === v || view.shown.includes(k)) }) }]} />
      </div>
    </div>
  );
}

