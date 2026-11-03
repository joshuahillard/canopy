import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Settings2, ShieldAlert, User } from 'lucide-react';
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

export interface ToolbarProps {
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

/** A button that opens a small checkbox list. Closes on outside click or Escape. */
function CheckPop({ label, count, options, checked, onToggle, onClear }: { label: string; count: number; options: { value: string; label: string }[]; checked: (v: string) => boolean; onToggle: (v: string) => void; onClear?: () => void }) {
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
        {label}{count > 0 && <span className="tb-n">{count}</span>}<ChevronDown size={12} aria-hidden />
      </button>
      {open && (
        <div className="tb-pop-menu glass" role="group" aria-label={label}>
          {options.length === 0 && <div className="tb-empty">Nothing to pick yet</div>}
          {options.map((o) => (
            <label key={o.value} className="tb-opt">
              <input type="checkbox" checked={checked(o.value)} onChange={() => onToggle(o.value)} />
              <span className="truncate">{o.label}</span>
            </label>
          ))}
          {onClear && count > 0 && <button type="button" className="tb-opt-clear" onClick={onClear}>Clear</button>}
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
              {v.name}{v.name === cfg.view && p.modified && <span className="tb-dot" title="Unsaved changes" aria-label="unsaved changes" />}
            </button>
          ))}
          {naming ? (
            <form className="tb-name" onSubmit={(e) => { e.preventDefault(); finishSave(); }}>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-label="View name" placeholder="View name"
                onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(false); } }} />
              <Button type="submit" variant="primary" disabled={!name.trim()}>Save</Button>
            </form>
          ) : <button type="button" className="tb-link" onClick={startSave}>Save view</button>}
        </div>
        <div className="tb-right">
          <button type="button" className={`tb-chip ${p.attention ? 'is-set' : ''}`} aria-pressed={p.attention} onClick={p.onAttention}>
            <ShieldAlert size={13} aria-hidden />Attention{p.issues > 0 && <span className="tb-n">{p.issues}</span>}
          </button>
          <Button icon={Settings2} onClick={p.onFields}>Board fields</Button>
        </div>
      </div>
      <div className="tb-row">
        <Select label="Group by" value={view.groupBy} onChange={(v) => p.onView({ groupBy: v as GroupKey, swimlane: view.swimlane === v ? null : view.swimlane })}>
          {GROUPS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
        </Select>
        <Select label="Swimlanes" value={view.swimlane ?? ''} onChange={(v) => p.onView({ swimlane: v ? (v as GroupKey) : null })}>
          <option value="">None</option>
          {GROUPS.filter((g) => g.value !== view.groupBy && g.value !== 'status').map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
        </Select>
        <Select label="Sort" value={view.sort} onChange={(v) => p.onView({ sort: v as SortKey })}>
          {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
        <span className="tb-sep" aria-hidden />
        {LIST_FILTERS.map((x) => (
          <CheckPop key={x.key} label={x.label} count={f[x.key].length} options={p.values[x.key].map((v) => ({ value: v, label: v }))}
            checked={(v) => f[x.key].includes(v)} onToggle={(v) => toggleIn(x.key, v)} onClear={() => setFilters({ [x.key]: [] } as Partial<Filters>)} />
        ))}
        <button type="button" className={`tb-chip ${f.blocked ? 'is-set' : ''}`} aria-pressed={f.blocked} onClick={() => setFilters({ blocked: !f.blocked })}>Blocked</button>
        <button type="button" className={`tb-chip ${f.overdue ? 'is-set' : ''}`} aria-pressed={f.overdue} onClick={() => setFilters({ overdue: !f.overdue })}>Overdue</button>
        <button type="button" className={`tb-chip ${f.gaps ? 'is-set' : ''}`} aria-pressed={f.gaps} onClick={() => setFilters({ gaps: !f.gaps })}>Has gaps</button>
        <button type="button" className={`tb-chip ${view.me ? 'is-set' : ''}`} aria-pressed={view.me} disabled={!cfg.me}
          title={cfg.me ? `Show only cards owned by ${cfg.me}` : 'Set your name in Board fields to use Me mode'} onClick={() => p.onView({ me: !view.me })}>
          <User size={13} aria-hidden />Me
        </button>
        {anyFilter && <button type="button" className="tb-link" onClick={clearAll}>Clear all</button>}
        <span className="tb-grow" />
        <CheckPop label="Fields shown" count={0} options={SHOWN_KEYS.map((k) => ({ value: k, label: SHOWN_LABEL[k] }))}
          checked={(v) => view.shown.includes(v as ShownKey)} onToggle={(v) => p.onView({ shown: view.shown.includes(v as ShownKey) ? view.shown.filter((x) => x !== v) : SHOWN_KEYS.filter((k) => k === v || view.shown.includes(k)) })} />
      </div>
    </div>
  );
}

