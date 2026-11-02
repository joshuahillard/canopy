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
  onExport: () => string;
  onImport: (text: string) => string | null;
};

/** Layout select, plus Save as and Delete while editing. */
export function LayoutPicker({ names, active, custom, editing, onPick, onSaveAs, onDelete, onExport, onImport }: Props) {
  const [naming, setNaming] = useState<string | null>(null);
  const [pasting, setPasting] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  if (pasting != null) {
    return (
      <form className="dg-layout-form" onSubmit={(e) => { e.preventDefault(); const err = onImport(pasting); if (err) setNote(err); else { setPasting(null); setNote(null); } }}>
        <label>
          <span className="sr-only">Paste a layout a teammate copied</span>
          <input autoFocus placeholder="Paste a copied layout" value={pasting} aria-invalid={Boolean(note)} aria-describedby={note ? 'dg-paste-note' : undefined}
            onChange={(e) => { setPasting(e.target.value); setNote(null); }} onKeyDown={(e) => { if (e.key === 'Escape') { setPasting(null); setNote(null); } }} />
        </label>
        <button type="submit" disabled={!pasting.trim()}>Add layout</button>
        <button type="button" onClick={() => { setPasting(null); setNote(null); }}>Cancel</button>
        {note && <span id="dg-paste-note" role="alert" className="dg-layout-note">{note}</span>}
      </form>
    );
  }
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
      {editing && (
        <button type="button" title="Copies this layout as text you can send a teammate" onClick={() => {
          void navigator.clipboard.writeText(onExport()).then(() => setNote('Copied'), () => setNote('Copy failed'));
          setTimeout(() => setNote(null), 2000);
        }}>{note ?? 'Copy layout'}</button>
      )}
      {editing && <button type="button" onClick={() => setPasting('')}>Paste layout</button>}
    </span>
  );
}
