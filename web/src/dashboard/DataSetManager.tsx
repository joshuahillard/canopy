import { useMemo, useState } from 'react';
import { Button, GlassOverlay, Menu } from '../ui';
import { Switch } from '../settings/ui';
import { DateField } from '../components/DateField';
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
  const [draft, setDraft] = useState<DataSet | null>(null);
  const options = useMemo(() => (facts ? facetValues(facts) : null), [facts]);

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
    <GlassOverlay open onClose={onClose} className="ds-dialog" labelledBy="ds-title">
      <div className="ds-head">
        <h2 id="ds-title">{draft ? (dataSets.some((d) => d.id === draft.id) ? 'Edit data set' : 'New data set') : 'Data sets'}</h2>
        <Button onClick={onClose}>Close</Button>
      </div>
      {!draft ? (
        <div className="ds-body">
          <p className="ds-note">A data set is a saved time frame and filter. Point any widget at one from Edit dashboard.</p>
          {dataSets.length === 0 ? <p className="ds-empty">No data sets yet.</p> : (
            <ul className="ds-list">
              {dataSets.map((s) => (
                <li key={s.id}>
                  <div className="ds-item-text"><strong>{s.name}</strong><span>{describe(s)}</span></div>
                  <Button aria-label={`Edit ${s.name}`} onClick={() => setDraft(s)}>Edit</Button>
                  <Button aria-label={`Delete ${s.name}`} onClick={() => onDelete(s.id)}>Delete</Button>
                </li>
              ))}
            </ul>
          )}
          <Button variant="primary" className="ds-new" disabled={dataSets.length >= 30}
            onClick={() => setDraft({ id: `ds-${Date.now().toString(36)}`, name: '', range: 'days30' })}>
            {dataSets.length >= 30 ? 'Limit of 30 reached' : 'New data set'}
          </Button>
        </div>
      ) : (
        <form className="ds-body" onSubmit={(e) => { e.preventDefault(); if (invalid) return; onSave({ ...draft, name: draft.name.trim() }); setDraft(null); }}>
          <label className="ds-field">
            <span>Name</span>
            <input autoFocus maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <div className="ds-field">
            <span>Time frame</span>
            <Menu label="Time frame" className="ds-menu" width={220} value={draft.range}
              trigger={RANGE_CHOICES.find((r) => r.id === draft.range)?.label}
              entries={RANGE_CHOICES.map((r) => ({ value: r.id, label: r.label }))}
              onSelect={(v) => {
                const { from: _f, to: _t, ...rest } = draft;
                setDraft({ ...rest, range: v as DataSet['range'] });
              }} />
          </div>
          {draft.range === 'custom' && (
            <div className="ds-row">
              <div className="ds-field"><span>From</span><DateField label="From" value={draft.from ?? ''} onChange={(v) => setDraft({ ...draft, from: v })} /></div>
              <div className="ds-field"><span>To</span><DateField label="To" value={draft.to ?? ''} onChange={(v) => setDraft({ ...draft, to: v })} /></div>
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
                        <div key={v} className="ds-check"><Switch on={chosen.includes(v)} label={`${label}: ${v}`} onChange={(on) => toggle(facet, v, on)} /><span title={v}>{v}</span></div>
                      ))}
                    </div>
                  )}
                </fieldset>
              );
            })}
          </div>
          <div className="ds-check">
            <Switch on={Boolean(draft.sinceFresh)} label="Only chats since Start fresh" onChange={(on) => {
              const { sinceFresh: _s, ...rest } = draft;
              setDraft(on ? { ...rest, sinceFresh: true } : rest);
            }} />
            <span>Only chats since Start fresh</span>
          </div>
          <div className="ds-actions">
            <Button type="submit" variant="primary" disabled={Boolean(invalid)}>Save data set</Button>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </form>
      )}
    </GlassOverlay>
  );
}
