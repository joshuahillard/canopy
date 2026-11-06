import { useEffect, useId, useRef, useState } from 'react';
import { CustomChartWidget } from './CustomChart';
import { newId } from '../board/api';
import { MAX_SETS } from './storage';
import { BREAKDOWNS, METRICS, isAllowed, type Breakdown, type ChartType, type CustomChart, type DataSet, type Facts, type Metric } from './facts';

const TYPES: [ChartType, string][] = [['bars', 'Bars'], ['line', 'Line'], ['stacked', 'Stacked bars'], ['donut', 'Donut'], ['number', 'Single number']];
const isTime = (b: Breakdown) => b === 'day' || b === 'hour';

function autoTitle(m: Metric, b: Breakdown) {
  const ml = METRICS.find(x => x.id === m)!.label, bl = BREAKDOWNS.find(x => x.id === b)!.label.toLowerCase();
  return b === 'none' ? ml : `${ml} by ${bl}`;
}
function typeOk(t: ChartType, b: Breakdown) {
  if (b === 'none') return t === 'number';
  if (t === 'line') return isTime(b);
  if (t === 'donut') return !isTime(b);
  return true;
}

/** `full`: the dashboard already keeps MAX_SETS charts, so a new one cannot be saved. */
export function CustomChartBuilder({ dataSets, facts, initial, full, onSave, onClose }: { dataSets: DataSet[]; facts: Facts | null; initial?: CustomChart; full?: boolean; onSave: (c: CustomChart) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const uid = useId();
  const [dataSet, setDataSet] = useState<string | null>(initial?.dataSet ?? null);
  const [metric, setMetric] = useState<Metric>(initial?.metric ?? 'tokens');
  const [by, setBy] = useState<Breakdown>(initial?.by ?? 'day');
  const [type, setType] = useState<ChartType>(initial?.type ?? 'bars');
  const [title, setTitle] = useState(initial?.title ?? autoTitle('tokens', 'day'));
  const [edited, setEdited] = useState(Boolean(initial));
  const [id] = useState(() => initial?.id ?? newId().slice(-8));
  const [now] = useState(() => Date.now());

  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);

  const change = (m: Metric, b: Breakdown) => {
    const nb = isAllowed(m, b) ? b : 'day';
    setMetric(m); setBy(nb);
    if (!typeOk(type, nb)) setType(nb === 'none' ? 'number' : 'bars');
    if (!edited) setTitle(autoTitle(m, nb));
  };

  const chart: CustomChart = { id, title: title.trim() || autoTitle(metric, by), dataSet, metric, by, type };
  const set = dataSets.find(s => s.id === dataSet) ?? null;
  const blocked = Boolean(full && !initial);

  return (
    <dialog ref={ref} className="cb-dialog" aria-labelledby={`${uid}-h`} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <form className="cb-form" onSubmit={(e) => { e.preventDefault(); if (!blocked) onSave(chart); }}>
        <h2 id={`${uid}-h`} className="cb-h">{initial ? 'Edit chart' : 'Add chart'}</h2>
        <div className="cb-grid">
          <div className="cb-fields">
            <label className="cb-field"><span>Data set</span>
              <select value={dataSet ?? ''} onChange={e => setDataSet(e.target.value || null)}>
                <option value="">Dashboard range</option>
                {dataSets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="cb-field"><span>Metric</span>
              <select value={metric} onChange={e => change(e.target.value as Metric, by)}>
                {METRICS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <label className="cb-field"><span>Breakdown</span>
              <select value={by} onChange={e => change(metric, e.target.value as Breakdown)}>
                {BREAKDOWNS.map(b => <option key={b.id} value={b.id} disabled={!isAllowed(metric, b.id)}>{b.label}</option>)}
              </select>
            </label>
            <div className="cb-field">
              <span id={`${uid}-t`}>Chart type</span>
              <div className="dg-seg cb-seg" role="radiogroup" aria-labelledby={`${uid}-t`} aria-label="Chart type">
                {TYPES.map(([t, text]) => (
                  <button key={t} type="button" role="radio" aria-checked={type === t} className={type === t ? 'is-on' : ''} disabled={!typeOk(t, by)} onClick={() => setType(t)}>{text}</button>
                ))}
              </div>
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
          <button type="button" className="cb-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="cb-btn cb-primary" disabled={blocked}>Save</button>
        </div>
      </form>
    </dialog>
  );
}
