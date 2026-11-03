import { useId, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { GlassOverlay } from '../ui/GlassOverlay';
import { COLORS, type BoardCfg, type Color, type Opt, type OptField } from './boardCfg';

export interface FieldSettingsProps {
  cfg: BoardCfg;
  lists: { id: string; title: string }[];
  onChange: (cfg: BoardCfg) => void;
  onClose: () => void;
}

const FIELDS: { key: OptField; label: string }[] = [
  { key: 'client', label: 'Client' }, { key: 'type', label: 'Type' }, { key: 'priority', label: 'Priority' }, { key: 'health', label: 'Health' },
];
const row: CSSProperties = { display: 'flex', alignItems: 'center', gap: 4 };
const group: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, margin: 0, padding: 0, border: 0, minWidth: 0 };
const num: CSSProperties = { width: 72 };

const move = <T,>(a: T[], i: number, d: number): T[] => {
  const j = i + d;
  if (j < 0 || j >= a.length) return a;
  const out = [...a];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
};

/** Editable list of named, colored entries (options or people). */
function OptList({ label, items, onChange, addLabel }: { label: string; items: Opt[]; onChange: (items: Opt[]) => void; addLabel: string }) {
  const set = (i: number, patch: Partial<Opt>) => onChange(items.map((o, k) => (k === i ? { ...o, ...patch } : o)));
  return (
    <fieldset style={group}>
      <legend className="bd-detail-label" style={{ padding: 0, marginBottom: 8 }}>{label}</legend>
      {items.length === 0 && <p className="bd-detail-warn" style={{ color: 'var(--text-3)' }}>None yet.</p>}
      {items.map((o, i) => (
        <div key={i} style={row}>
          <span className={`bd-fc bd-c-${o.color}`} aria-hidden style={{ width: 12, height: 12, padding: 0, borderRadius: 999, flex: 'none' }} />
          <input className="bd-detail-select" style={{ flex: 1 }} value={o.name} aria-label={`${label} ${i + 1} name`} onChange={(e) => set(i, { name: e.target.value })} />
          <select className="bd-detail-select" value={o.color} aria-label={`${o.name || label} color`} onChange={(e) => set(i, { color: e.target.value as Color })}>
            {COLORS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button type="button" className="nk-icon-btn" aria-label={`Move ${o.name} up`} disabled={i === 0} onClick={() => onChange(move(items, i, -1))}><ArrowUp size={14} aria-hidden /></button>
          <button type="button" className="nk-icon-btn" aria-label={`Move ${o.name} down`} disabled={i === items.length - 1} onClick={() => onChange(move(items, i, 1))}><ArrowDown size={14} aria-hidden /></button>
          <button type="button" className="nk-icon-btn" aria-label={`Remove ${o.name}`} onClick={() => onChange(items.filter((_, k) => k !== i))}><Trash2 size={14} aria-hidden /></button>
        </div>
      ))}
      <button type="button" className="tb-link" style={{ alignSelf: 'flex-start' }} onClick={() => onChange([...items, { name: '', color: 'gray' }])}>
        <Plus size={12} aria-hidden /> {addLabel}
      </button>
    </fieldset>
  );
}

/** Right side sheet for the board's field options, people, WIP limits and list roles. Every change calls onChange with the whole config. */
export function FieldSettings({ cfg, lists, onChange, onClose }: FieldSettingsProps) {
  const id = useId();
  const patch = (p: Partial<BoardCfg>) => onChange({ ...cfg, ...p });
  const toggle = (key: 'nextUp' | 'active', title: string, on: boolean) =>
    patch({ [key]: on ? [...cfg[key], title] : cfg[key].filter((t) => t !== title) } as Partial<BoardCfg>);
  const setWip = (title: string, v: string) => {
    const n = Math.floor(Number(v));
    const wip = { ...cfg.wip };
    if (v === '' || !(n > 0)) delete wip[title]; else wip[title] = n;
    patch({ wip });
  };
  const me = cfg.people.some((p) => p.name === cfg.me) || !cfg.me ? null : cfg.me;

  return (
    <GlassOverlay open onClose={onClose} labelledBy={`${id}-h`} className="bd-detail">
      <header className="bd-detail-head">
        <h2 id={`${id}-h`} className="bd-detail-h">Board fields</h2>
        <button type="button" className="nk-icon-btn" aria-label="Close board fields" onClick={onClose}><X size={16} aria-hidden /></button>
      </header>
      <div className="bd-detail-body">
        {FIELDS.map((f) => (
          <OptList key={f.key} label={f.label} addLabel={`Add ${f.label.toLowerCase()}`} items={cfg.options[f.key]}
            onChange={(items) => patch({ options: { ...cfg.options, [f.key]: items } })} />
        ))}
        <OptList label="People" addLabel="Add person" items={cfg.people} onChange={(people) => patch({ people })} />
        <label className="bd-detail-fld" htmlFor={`${id}-me`}>
          <span className="bd-detail-label">Me (used by Me mode)</span>
          <select id={`${id}-me`} className="bd-detail-select" value={cfg.me} onChange={(e) => patch({ me: e.target.value })}>
            <option value="">Nobody</option>
            {me && <option value={me}>{me}</option>}
            {cfg.people.filter((p) => p.name).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
          </select>
        </label>
        <label className="bd-detail-fld" htmlFor={`${id}-ceil`}>
          <span className="bd-detail-label">Most active cards per person</span>
          <input id={`${id}-ceil`} type="number" min={1} className="bd-detail-select" style={num} value={cfg.ownerCeiling}
            onChange={(e) => patch({ ownerCeiling: Math.max(1, Math.floor(Number(e.target.value)) || 1) })} />
        </label>
        <fieldset style={group}>
          <legend className="bd-detail-label" style={{ padding: 0, marginBottom: 8 }}>Lists</legend>
          {lists.map((l) => (
            <div key={l.id} style={{ ...row, flexWrap: 'wrap', gap: 8 }}>
              <span style={{ flex: 1, minWidth: 96, fontSize: 13, color: 'var(--text)' }}>{l.title}</span>
              <select className="bd-detail-select" value={cfg.listColors[l.title] ?? ''} aria-label={`${l.title} color`}
                onChange={(e) => { const lc = { ...cfg.listColors }; if (e.target.value) lc[l.title] = e.target.value as Color; else delete lc[l.title]; patch({ listColors: lc }); }}>
                <option value="">No color</option>
                {COLORS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <input type="number" min={1} className="bd-detail-select" style={num} placeholder="WIP" aria-label={`${l.title} WIP limit`}
                value={cfg.wip[l.title] ?? ''} onChange={(e) => setWip(l.title, e.target.value)} />
              <label style={{ ...row, fontSize: 12, color: 'var(--text-2)' }}>
                <input type="checkbox" checked={cfg.nextUp.includes(l.title)} onChange={(e) => toggle('nextUp', l.title, e.target.checked)} /> Next up
              </label>
              <label style={{ ...row, fontSize: 12, color: 'var(--text-2)' }}>
                <input type="checkbox" checked={cfg.active.includes(l.title)} onChange={(e) => toggle('active', l.title, e.target.checked)} /> Active
              </label>
            </div>
          ))}
        </fieldset>
      </div>
    </GlassOverlay>
  );
}
