import { useId, useState } from 'react';
import { CustomChartWidget } from './CustomChart';
import { Button, GlassOverlay, Menu } from '../ui';
import { newId } from '../board/api';
import { MAX_SETS } from './storage';
import { BREAKDOWNS, METRICS, isAllowed, type Breakdown, type ChartType, type CustomChart, type DataSet, type Facts, type Metric } from './facts';

const TYPES: [ChartType, string, string][] = [['bars', 'Bars', 'Bars'], ['line', 'Line', 'Line'], ['stacked', 'Stacked', 'Stacked bars'], ['donut', 'Donut', 'Donut'], ['number', 'Number', 'Single number']];
const isTime = (b: Breakdown) => b === 'day' || b === 'hour';

function autoTitle(m: Metric, b: Breakdown) {
  const ml = METRICS.find(x => x.id === m)!.label, bl = BREAKDOWNS.find(x => x.id === b)!.label.toLowerCase();
  return b === 'none' ? ml : `${ml} by ${bl}`;
}
const typeWhy = (t: ChartType, b: Breakdown) => (typeOk(t, b) ? undefined : b === 'none' ? 'Total has no breakdown, so only Single number applies.' : t === 'donut' ? 'Donut needs a breakdown other than Day or Hour.' : 'Line needs a Day or Hour breakdown.');
function typeOk(t: ChartType, b: Breakdown) {
  if (b === 'none') return t === 'number';
  if (t === 'line') return isTime(b);
  if (t === 'donut') return !isTime(b);
  return true;
}

/** `full`: the dashboard already keeps MAX_SETS charts, so a new one cannot be saved. */
export function CustomChartBuilder({ dataSets, facts, initial, full, onSave, onClose }: { dataSets: DataSet[]; facts: Facts | null; initial?: CustomChart; full?: boolean; onSave: (c: CustomChart) => void; onClose: () => void }) {
  const uid = useId();
  const [dataSet, setDataSet] = useState<string | null>(initial?.dataSet ?? null);
  const [metric, setMetric] = useState<Metric>(initial?.metric ?? 'tokens');
  const [by, setBy] = useState<Breakdown>(initial?.by ?? 'day');
  const [type, setType] = useState<ChartType>(initial?.type ?? 'bars');
  const [title, setTitle] = useState(initial?.title ?? autoTitle('tokens', 'day'));
  const [edited, setEdited] = useState(Boolean(initial));
  const [id] = useState(() => initial?.id ?? newId().slice(-8));
  const [now] = useState(() => Date.now());

  const change = (m: Metric, b: Breakdown) => {
    const nb = isAllowed(m, b) ? b : 'day';
    setMetric(m); setBy(nb);
    if (!typeOk(type, nb)) setType(nb === 'none' ? 'number' : 'bars');
    if (!edited) setTitle(autoTitle(m, nb));
  };

  const chart: CustomChart = { id, title: title.trim() || autoTitle(metric, by), dataSet, metric, by, type };
  const set = dataSets.find(s => s.id === dataSet) ?? null;
  const blocked = Boolean(full && !initial);

  const hint = [...new Set(TYPES.map(([t]) => typeWhy(t, by)).filter(Boolean))].join(' ');

  return (
    <GlassOverlay open onClose={onClose} className="cb-dialog" labelledBy={`${uid}-h`}>
      <form className="cb-form" onSubmit={(e) => { e.preventDefault(); if (!blocked) onSave(chart); }}>
        <h2 id={`${uid}-h`} className="cb-h">{initial ? 'Edit chart' : 'Add chart'}</h2>
        <div className="cb-grid">
          <div className="cb-fields">
            <div className="cb-field"><span>Data set</span>
              <Menu label="Data set" className="cb-menu" width={300} value={dataSet ?? ''} onSelect={(v) => setDataSet(v || null)}
                trigger={set?.name ?? 'Dashboard range'}
                entries={[{ value: '', label: 'Dashboard range' }, ...dataSets.map(s => ({ value: s.id, label: s.name }))]} />
            </div>
            <div className="cb-field"><span>Metric</span>
              <Menu label="Metric" className="cb-menu" width={300} value={metric} onSelect={(v) => change(v as Metric, by)}
                trigger={METRICS.find(m => m.id === metric)?.label}
                entries={METRICS.map(m => ({ value: m.id, label: m.label }))} />
            </div>
            <div className="cb-field"><span>Breakdown</span>
              <Menu label="Breakdown" className="cb-menu" width={300} value={by} onSelect={(v) => change(metric, v as Breakdown)}
                trigger={BREAKDOWNS.find(b => b.id === by)?.label}
                entries={BREAKDOWNS.map(b => ({ value: b.id, label: b.label, disabled: !isAllowed(metric, b.id) }))} />
            </div>
            <div className="cb-field">
              <span id={`${uid}-t`}>Chart type</span>
              <div className="cb-seg" role="radiogroup" aria-labelledby={`${uid}-t`}>
                {TYPES.map(([t, text, full]) => (
                  <button key={t} type="button" role="radio" aria-checked={type === t} aria-label={full} title={typeWhy(t, by) ?? full} className={type === t ? 'is-on' : ''} disabled={!typeOk(t, by)} onClick={() => setType(t)}>{text}</button>
                ))}
              </div>
              {hint && <span className="cb-hint">{hint}</span>}
            </div>
            <label className="cb-field"><span>Title</span>
              <input type="text" value={title} maxLength={80} onChange={e => { setTitle(e.target.value); setEdited(true); }} />
            </label>
          </div>
          <div className="cb-preview" role="group" aria-label="Preview">
            <CustomChartWidget chart={chart} facts={facts} set={set} range="days30" now={now} />
          </div>
        </div>
        {blocked && <p className="cb-full" role="alert">This dashboard holds {MAX_SETS} charts, the most it keeps. Remove a chart to add another.</p>}
        <div className="cb-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={blocked}>Save</Button>
        </div>
      </form>
    </GlassOverlay>
  );
}
