import { useEffect, useMemo, useRef, useState } from 'react';
import { facetValues, type DataSet, type Facet, type Facts } from './facts';

const RANGE_CHOICES: { id: DataSet['range']; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'days7', label: '7 days' },
  { id: 'days30', label: '30 days' },
  { id: 'days90', label: '90 days' },
  { id: 'year', label: '1 year' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Custom' },
];
const FILTERS: { facet: Facet; label: string }[] = [
  { facet: 'project', label: 'Project' },
  { facet: 'engine', label: 'Engine' },
  { facet: 'model', label: 'Model' },
  { facet: 'host', label: 'Machine' },
  { facet: 'agent', label: 'Agent' },
  { facet: 'folder', label: 'Folder' },
];

const describe = (s: DataSet) => {
  const when = s.range === 'custom' ? `${s.from ?? '?'} to ${s.to ?? '?'}` : RANGE_CHOICES.find((r) => r.id === s.range)?.label ?? s.range;
  const parts = FILTERS.filter((f) => s[f.facet]?.length).map((f) => `${f.label.toLowerCase()}: ${s[f.facet]!.join(', ')}`);
  if (s.sinceFresh) parts.push('since Start fresh');
  return [when, ...parts].join('; ');
};

type Props = {
  dataSets: DataSet[];
  facts: Facts | null;
  onSave: (set: DataSet) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
};

/** Dialog to create, edit and delete data sets: saved, named filters a widget can read instead of the dashboard range. */
export function DataSetManager({ dataSets, facts, onSave, onDelete, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<DataSet | null>(null);
  const options = useMemo(() => (facts ? facetValues(facts) : null), [facts]);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  const invalid = draft && (!draft.name.trim()
    || (draft.range === 'custom' && (!draft.from || !draft.to || draft.from > draft.to)));

  const toggle = (facet: Facet, value: string, on: boolean) => setDraft((d) => {
    if (!d) return d;
    const next = (d[facet] ?? []).filter((v) => v !== value);
    if (on) next.push(value);
    const { [facet]: _old, ...rest } = d;
    return next.length ? { ...rest, [facet]: next } : rest;
  });

  return (
    <dialog ref={dialog} className="ds-dialog" aria-labelledby="ds-title" onCancel={(e) => { e.preventDefault(); onClose(); }} onClose={onClose}>
      <div className="ds-head">
        <h2 id="ds-title">{draft ? (dataSets.some((d) => d.id === draft.id) ? 'Edit data set' : 'New data set') : 'Data sets'}</h2>
        <button type="button" className="ds-btn" onClick={onClose}>Close</button>
      </div>
      {!draft ? (
        <div className="ds-body">
          <p className="ds-note">A data set is a saved time frame and filter. Point any widget at one from Edit dashboard.</p>
          {dataSets.length === 0 ? <p className="ds-empty">No data sets yet.</p> : (
            <ul className="ds-list">
              {dataSets.map((s) => (
                <li key={s.id}>
                  <div className="ds-item-text"><strong>{s.name}</strong><span>{describe(s)}</span></div>
                  <button type="button" className="ds-btn" aria-label={`Edit ${s.name}`} onClick={() => setDraft(s)}>Edit</button>
                  <button type="button" className="ds-btn" aria-label={`Delete ${s.name}`} onClick={() => onDelete(s.id)}>Delete</button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="ds-btn ds-primary" disabled={dataSets.length >= 30}
            onClick={() => setDraft({ id: `ds-${Date.now().toString(36)}`, name: '', range: 'days30' })}>
            {dataSets.length >= 30 ? 'Limit of 30 reached' : 'New data set'}
          </button>
        </div>
      ) : (
        <form className="ds-body" onSubmit={(e) => { e.preventDefault(); if (invalid) return; onSave({ ...draft, name: draft.name.trim() }); setDraft(null); }}>
          <label className="ds-field">
            <span>Name</span>
            <input autoFocus maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label className="ds-field">
            <span>Time frame</span>
            <select value={draft.range} onChange={(e) => {
              const range = e.target.value as DataSet['range'];
              const { from: _f, to: _t, ...rest } = draft;
              setDraft({ ...rest, range });
            }}>
              {RANGE_CHOICES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </label>
          {draft.range === 'custom' && (
            <div className="ds-row">
              <label className="ds-field"><span>From</span><input type="date" value={draft.from ?? ''} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></label>
              <label className="ds-field"><span>To</span><input type="date" value={draft.to ?? ''} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></label>
            </div>
          )}
          {draft.range === 'custom' && draft.from && draft.to && draft.from > draft.to && <p role="alert" className="ds-error">From must be on or before To.</p>}
          <div className="ds-filters">
            {FILTERS.map(({ facet, label }) => {
              const chosen = draft[facet] ?? [];
              const all = [...new Set([...(options?.[facet] ?? []), ...chosen])];
              return (
                <fieldset key={facet} className="ds-fieldset">
                  <legend>{label}{chosen.length ? ` (${chosen.length})` : ''}</legend>
                  {all.length === 0 ? <p className="ds-empty">{options ? 'No values yet' : 'Loading...'}</p> : (
                    <div className="ds-checks">
                      {all.map((v) => (
                        <label key={v}><input type="checkbox" checked={chosen.includes(v)} onChange={(e) => toggle(facet, v, e.target.checked)} /><span title={v}>{v}</span></label>
                      ))}
                    </div>
                  )}
                </fieldset>
              );
            })}
          </div>
          <label className="ds-check">
            <input type="checkbox" checked={Boolean(draft.sinceFresh)} onChange={(e) => {
              const { sinceFresh: _s, ...rest } = draft;
              setDraft(e.target.checked ? { ...rest, sinceFresh: true } : rest);
            }} />
            <span>Only chats since Start fresh</span>
          </label>
          <div className="ds-actions">
            <button type="submit" className="ds-btn ds-primary" disabled={Boolean(invalid)}>Save data set</button>
            <button type="button" className="ds-btn" onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </form>
      )}
    </dialog>
  );
}
