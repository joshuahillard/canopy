import { useState } from 'react';
import { PRESETS } from './storage';

type Props = {
  names: string[];
  active: string;
  custom: boolean;
  editing: boolean;
  onPick: (name: string) => void;
  onSaveAs: (name: string) => boolean;
  onDelete: (name: string) => void;
};

/** Layout select, plus Save as and Delete while editing. */
export function LayoutPicker({ names, active, custom, editing, onPick, onSaveAs, onDelete }: Props) {
  const [naming, setNaming] = useState<string | null>(null);
  const taken = naming != null && (Boolean(PRESETS[naming.trim()]) || names.includes(naming.trim()));

  if (naming != null) {
    return (
      <form className="dg-layout-form" onSubmit={(e) => { e.preventDefault(); if (!taken && onSaveAs(naming)) setNaming(null); }}>
        <label>
          <span className="sr-only">New layout name</span>
          <input autoFocus maxLength={40} placeholder="Layout name" value={naming} aria-invalid={taken}
            onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(null); }} />
        </label>
        <button type="submit" disabled={!naming.trim() || taken}>{taken ? 'Name in use' : 'Save'}</button>
        <button type="button" onClick={() => setNaming(null)}>Cancel</button>
      </form>
    );
  }

  return (
    <span className="dg-layout">
      <label>
        <span className="dg-layout-label">Layout</span>
        <select className="hm-dash-range dg-layout-select" value={active} onChange={(e) => onPick(e.target.value)}>
          {names.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      {editing && <button type="button" onClick={() => setNaming('')}>Save as new</button>}
      {editing && custom && <button type="button" onClick={() => onDelete(active)}>Delete layout</button>}
    </span>
  );
}
