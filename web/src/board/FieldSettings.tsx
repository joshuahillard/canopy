import { useId, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { Button, GlassOverlay, IconButton, Menu } from '../ui';
import { Switch } from '../settings/ui';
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
const colorEntries = COLORS.map((c) => ({ value: c, label: c }));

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
          <input className="st-input" style={{ flex: 1 }} value={o.name} aria-label={`${label} ${i + 1} name`} onChange={(e) => set(i, { name: e.target.value })} />
          <Menu label={`${o.name || label} color`} trigger={<span>{o.color}</span>} entries={colorEntries} value={o.color} onSelect={(c) => set(i, { color: c as Color })} width={160} />
          <IconButton icon={ArrowUp} label={`Move ${o.name} up`} disabled={i === 0} onClick={() => onChange(move(items, i, -1))} />
          <IconButton icon={ArrowDown} label={`Move ${o.name} down`} disabled={i === items.length - 1} onClick={() => onChange(move(items, i, 1))} />
          <IconButton icon={Trash2} label={`Remove ${o.name}`} onClick={() => onChange(items.filter((_, k) => k !== i))} />
        </div>
      ))}
      <Button variant="ghost" icon={Plus} className="self-start" onClick={() => onChange([...items, { name: '', color: 'gray' }])}>{addLabel}</Button>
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
        <IconButton icon={X} label="Close board fields" onClick={onClose} />
      </header>
      <div className="bd-detail-body">
        {FIELDS.map((f) => (
          <OptList key={f.key} label={f.label} addLabel={`Add ${f.label.toLowerCase()}`} items={cfg.options[f.key]}
            onChange={(items) => patch({ options: { ...cfg.options, [f.key]: items } })} />
        ))}
        <OptList label="People" addLabel="Add person" items={cfg.people} onChange={(people) => patch({ people })} />
        <div className="bd-detail-fld">
          <span className="bd-detail-label">Me (used by Me mode)</span>
          <Menu label="Me" trigger={<span>{cfg.me || 'Nobody'}</span>} value={cfg.me} onSelect={(v) => patch({ me: v })} width={240}
            entries={[{ value: '', label: 'Nobody' }, ...(me ? [{ value: me, label: me }] : []), ...cfg.people.filter((p) => p.name).map((p) => ({ value: p.name, label: p.name }))]} />
        </div>
        <label className="bd-detail-fld" htmlFor={`${id}-ceil`}>
          <span className="bd-detail-label">Most active cards per person</span>
          <input id={`${id}-ceil`} type="number" min={1} className="st-input" style={num} value={cfg.ownerCeiling}
            onChange={(e) => patch({ ownerCeiling: Math.max(1, Math.floor(Number(e.target.value)) || 1) })} />
        </label>
        <div className="st-row">
          <span style={{ fontSize: 13, color: 'var(--text)' }}>Start a chat for each card moved to Next, up to the Active list's WIP limit (2 if unset)</span>
          <Switch on={cfg.pull} label="Start a chat for each card moved to Next" onChange={(on) => patch({ pull: on })} />
        </div>
        <fieldset style={group}>
          <legend className="bd-detail-label" style={{ padding: 0, marginBottom: 8 }}>Lists</legend>
          {lists.map((l) => (
            <div key={l.id} style={{ ...row, flexWrap: 'wrap', gap: 8 }}>
              <span style={{ flex: 1, minWidth: 96, fontSize: 13, color: 'var(--text)' }}>{l.title}</span>
              <Menu label={`${l.title} color`} trigger={<span>{cfg.listColors[l.title] ?? 'No color'}</span>} entries={[{ value: '', label: 'No color' }, ...colorEntries]} value={cfg.listColors[l.title] ?? ''} width={160}
                onSelect={(v) => { const lc = { ...cfg.listColors }; if (v) lc[l.title] = v as Color; else delete lc[l.title]; patch({ listColors: lc }); }} />
              <input type="number" min={1} className="st-input" style={num} placeholder="WIP" aria-label={`${l.title} WIP limit`}
                value={cfg.wip[l.title] ?? ''} onChange={(e) => setWip(l.title, e.target.value)} />
              <span style={{ ...row, gap: 8, fontSize: 12, color: 'var(--text)' }}>Next up <Switch on={cfg.nextUp.includes(l.title)} label={`${l.title} is Next up`} onChange={(on) => toggle('nextUp', l.title, on)} /></span>
              <span style={{ ...row, gap: 8, fontSize: 12, color: 'var(--text)' }}>Active <Switch on={cfg.active.includes(l.title)} label={`${l.title} is Active`} onChange={(on) => toggle('active', l.title, on)} /></span>
            </div>
          ))}
        </fieldset>
      </div>
    </GlassOverlay>
  );
}
