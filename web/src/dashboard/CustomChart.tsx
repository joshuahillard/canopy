import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Panel } from './UsageWidgets';
import { RANGE_LABEL, type UsageRange } from './usageMath';
import {
  METRICS, BREAKDOWNS, TOKEN_BASIS, breakdown, dataSetWindow, filterFacts, formatMetric, isAllowed, metricTotal,
  type BreakdownRow, type CustomChart, type DataSet, type Facts, type Metric,
} from './facts';

const MAX_SERIES = 8;
const isTime = (by: string) => by === 'day' || by === 'hour';
/** Series color by position. The eighth slot is Other when anything was folded; hues are never cycled. */
const slot = (i: number) => `var(--cc-${Math.min(i, MAX_SERIES - 1) + 1})`;
const otherSlot = 'var(--cc-other)';

/** Keeps the first MAX_SERIES - 1 rows and folds the rest into "Other". Time rows are never folded. */
function fold(rows: BreakdownRow[], by: string): BreakdownRow[] {
  if (isTime(by) || rows.length <= MAX_SERIES) return rows;
  const head = rows.slice(0, MAX_SERIES - 1), rest = rows.slice(MAX_SERIES - 1);
  const parts: Record<string, number> = {};
  for (const r of rest) for (const [k, v] of Object.entries(r.parts ?? {})) parts[k] = (parts[k] ?? 0) + v;
  return [...head, { key: 'Other', label: 'Other', value: rest.reduce((n, r) => n + r.value, 0), parts: rest.some(r => r.parts) ? parts : undefined }];
}

/** Part keys ordered by total, folded to MAX_SERIES with the tail as Other. */
function partKeys(rows: BreakdownRow[]): string[] {
  const t = new Map<string, number>();
  for (const r of rows) for (const [k, v] of Object.entries(r.parts ?? {})) t.set(k, (t.get(k) ?? 0) + v);
  const keys = [...t.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
  return keys.length > MAX_SERIES ? [...keys.slice(0, MAX_SERIES - 1), 'Other'] : keys;
}
function partsOf(r: BreakdownRow, keys: string[]): [string, number][] {
  const out = new Map<string, number>(keys.map(k => [k, 0]));
  for (const [k, v] of Object.entries(r.parts ?? {})) {
    const t = out.has(k) ? k : 'Other';
    if (out.has(t)) out.set(t, (out.get(t) ?? 0) + v);
  }
  return [...out.entries()];
}
const colorOf = (keys: string[], k: string) => (k === 'Other' ? otherSlot : slot(keys.indexOf(k)));

type Tip = { x: number; y: number; head: string; lines: { color?: string; label: string; value: string }[] };

function useTip() {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const show = (el: Element, head: string, lines: Tip['lines']) => {
    const b = box.current?.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (b) setTip({ x: r.left - b.left + r.width / 2, y: r.top - b.top, head, lines });
  };
  const node = tip && (
    <div className="dg-chart-tip cc-tip" style={{ left: tip.x, top: tip.y }} role="presentation">
      <div className="dg-chart-tip-h">{tip.head}</div>
      {tip.lines.map((l, i) => <div key={i} className="dg-chart-tip-row">{l.color && <i style={{ background: l.color }} />}<span>{l.label}</span><b>{l.value}</b></div>)}
    </div>
  );
  return { box, show, hide: () => setTip(null), node };
}

function Legend({ items }: { items: { label: string; color: string; value?: string }[] }) {
  if (items.length < 2) return null;
  return <ul className="cc-legend">{items.map(i => <li key={i.label}><i style={{ background: i.color }} /><span className="dg-trunc">{i.label}</span>{i.value && <b className="dg-num">{i.value}</b>}</li>)}</ul>;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Short axis text: day keys as "Oct 4", hour labels as "9a" or "3p". Tooltips keep the full label. */
function axisLabel(r: BreakdownRow): string {
  const d = /^\d{4}-(\d{2})-(\d{2})$/.exec(r.key);
  if (d && MONTHS[+d[1] - 1]) return `${MONTHS[+d[1] - 1]} ${+d[2]}`;
  const h = /^(\d{1,2}):00$/.exec(r.label);
  if (h) { const n = +h[1]; return `${n % 12 || 12}${n < 12 ? 'a' : 'p'}`; }
  return r.label;
}

function xTicks(n: number, max: number): Set<number> {
  const step = Math.max(1, Math.ceil(n / max));
  return new Set(Array.from({ length: n }, (_, i) => i).filter(i => i % step === 0));
}

function YGrid({ metric, max }: { metric: Metric; max: number }) {
  return <div className="cc-ygrid" aria-hidden="true"><span>{formatMetric(metric, max)}</span><span>{formatMetric(metric, max / 2)}</span><span>0</span></div>;
}

function Columns({ rows, metric, stacked }: { rows: BreakdownRow[]; metric: Metric; stacked: boolean }) {
  const { box, show, hide, node } = useTip();
  const keys = stacked ? partKeys(rows) : [];
  const max = Math.max(1, ...rows.map(r => r.value));
  const ticks = xTicks(rows.length, 6);
  return (
    <div className="cc-plot" ref={box}>
      <YGrid metric={metric} max={max} />
      <div className="cc-cols" onMouseLeave={hide}>
        {rows.map((r, i) => {
          const segs = stacked ? partsOf(r, keys).filter(s => s[1] > 0) : [];
          const lines = stacked
            ? [...segs.map(s => ({ color: colorOf(keys, s[0]), label: s[0], value: formatMetric(metric, s[1]) })), { label: 'Total', value: formatMetric(metric, r.value) }]
            : [{ label: r.label, value: formatMetric(metric, r.value) }];
          const on = (e: { currentTarget: Element }) => show(e.currentTarget, r.label, lines);
          return (
            <div key={r.key} className="cc-col" tabIndex={0} role="img" aria-label={`${r.label}: ${formatMetric(metric, r.value)}`} onMouseEnter={on} onFocus={on} onBlur={hide}>
              <div className="cc-stack" style={{ height: `${(r.value / max) * 100}%` }}>
                {stacked
                  ? [...segs].reverse().map(s => <span key={s[0]} className="cc-seg" style={{ flexGrow: s[1], background: colorOf(keys, s[0]) }} />)
                  : <span className="cc-seg" style={{ flexGrow: 1, background: 'var(--cc-1)' }} />}
              </div>
              {ticks.has(i) && <span className="cc-xl">{axisLabel(r)}</span>}
            </div>
          );
        })}
      </div>
      {node}
      {stacked && <Legend items={keys.map(k => ({ label: k, color: colorOf(keys, k) }))} />}
    </div>
  );
}

function Rows({ rows, metric, stacked }: { rows: BreakdownRow[]; metric: Metric; stacked: boolean }) {
  const { box, show, hide, node } = useTip();
  const keys = stacked ? partKeys(rows) : [];
  const max = Math.max(1, ...rows.map(r => r.value));
  return (
    <div className="cc-plot" ref={box}>
      <ul className="cc-rows" onMouseLeave={hide}>
        {rows.map(r => {
          const segs = stacked ? partsOf(r, keys).filter(s => s[1] > 0) : [];
          const lines = stacked
            ? [...segs.map(s => ({ color: colorOf(keys, s[0]), label: s[0], value: formatMetric(metric, s[1]) })), { label: 'Total', value: formatMetric(metric, r.value) }]
            : [{ label: r.label, value: formatMetric(metric, r.value) }];
          const on = (e: { currentTarget: Element }) => show(e.currentTarget, r.label, lines);
          return (
            <li key={r.key} className="cc-row" tabIndex={0} role="img" aria-label={`${r.label}: ${formatMetric(metric, r.value)}`} onMouseEnter={on} onFocus={on} onBlur={hide}>
              <span className="cc-rl dg-trunc" title={r.label}>{r.label}</span>
              <span className="cc-track">
                <span className="cc-bar" style={{ width: `${(r.value / max) * 100}%` }}>
                  {stacked
                    ? segs.map(s => <span key={s[0]} className="cc-seg" style={{ flexGrow: s[1], background: colorOf(keys, s[0]) }} />)
                    : <span className="cc-seg" style={{ flexGrow: 1, background: 'var(--cc-1)' }} />}
                </span>
              </span>
              <b className="cc-rv dg-num">{formatMetric(metric, r.value)}</b>
            </li>
          );
        })}
      </ul>
      {node}
      {stacked && <Legend items={keys.map(k => ({ label: k, color: colorOf(keys, k) }))} />}
    </div>
  );
}

function Line({ rows, metric }: { rows: BreakdownRow[]; metric: Metric }) {
  const { box, show, hide, node } = useTip();
  const [at, setAt] = useState<number | null>(null);
  const max = Math.max(1, ...rows.map(r => r.value));
  const n = rows.length;
  const px = (i: number) => (n === 1 ? 50 : ((i + 0.5) / n) * 100);
  const py = (v: number) => 100 - (v / max) * 100;
  const pts = rows.map((r, i) => `${px(i)},${py(r.value)}`).join(' ');
  const ticks = xTicks(n, 6);
  const off = () => { hide(); setAt(null); };
  return (
    <div className="cc-plot" ref={box}>
      <YGrid metric={metric} max={max} />
      <div className="cc-line" onMouseLeave={off}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline points={pts} fill="none" stroke="var(--cc-1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {at !== null && <span className="cc-guide" style={{ left: `${px(at)}%` }} />}
        {rows.map((r, i) => {
          const on = (e: { currentTarget: Element }) => {
            setAt(i);
            show(e.currentTarget.querySelector('i') ?? e.currentTarget, r.label, [{ label: r.label, value: formatMetric(metric, r.value) }]);
          };
          return (
            <span key={r.key} className="cc-pt" style={{ left: `${(i / n) * 100}%`, width: `${100 / n}%` }} tabIndex={0} role="img" aria-label={`${r.label}: ${formatMetric(metric, r.value)}`} onMouseEnter={on} onFocus={on} onBlur={off}>
              <i style={{ top: `${py(r.value)}%`, opacity: at === i ? 1 : 0 }} />
            </span>
          );
        })}
      </div>
      <div className="cc-xaxis" aria-hidden="true">{rows.map((r, i) => ticks.has(i) && <span key={r.key} style={{ left: `${px(i)}%` }}>{axisLabel(r)}</span>)}</div>
      {node}
    </div>
  );
}

function Donut({ rows, metric, total }: { rows: BreakdownRow[]; metric: Metric; total: number }) {
  const { box, show, hide, node } = useTip();
  const sum = rows.reduce((n, r) => n + r.value, 0) || 1;
  const R = 38, C = 2 * Math.PI * R, gap = rows.length > 1 ? 1.2 : 0;
  const color = (r: BreakdownRow, i: number) => (r.key === 'Other' && rows.length === MAX_SERIES ? otherSlot : slot(i));
  let acc = 0;
  return (
    <div className="cc-donut">
      <div className="cc-ring" ref={box}>
        <svg viewBox="0 0 100 100" role="presentation" onMouseLeave={hide}>
          {rows.map((r, i) => {
            const len = (r.value / sum) * C, start = acc;
            acc += len;
            const on = (e: { currentTarget: Element }) => show(e.currentTarget, r.label, [{ color: color(r, i), label: `${Math.round((r.value / sum) * 100)}%`, value: formatMetric(metric, r.value) }]);
            return <circle key={r.key} cx="50" cy="50" r={R} fill="none" stroke={color(r, i)} strokeWidth="14" strokeDasharray={`${Math.max(0, len - gap)} ${C}`} strokeDashoffset={-start} transform="rotate(-90 50 50)" tabIndex={0} aria-label={`${r.label}: ${formatMetric(metric, r.value)}`} onMouseEnter={on} onFocus={on} onBlur={hide} />;
          })}
        </svg>
        <div className="cc-center"><b className="dg-num">{formatMetric(metric, total)}</b><span>total</span></div>
        {node}
      </div>
      <Legend items={rows.map((r, i) => ({ label: r.label, color: color(r, i), value: `${Math.round((r.value / sum) * 100)}%` }))} />
    </div>
  );
}

function Table({ rows, metric, by }: { rows: BreakdownRow[]; metric: Metric; by: string }) {
  const m = METRICS.find(x => x.id === metric)!.label, b = BREAKDOWNS.find(x => x.id === by)?.label ?? by;
  return (
    <table className="cc-sr">
      <caption>{m} by {b}</caption>
      <thead><tr><th scope="col">{b}</th><th scope="col">{m}</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.key}><th scope="row">{r.label}</th><td>{formatMetric(metric, r.value)}</td></tr>)}</tbody>
    </table>
  );
}

export function CustomChartWidget({ chart, facts, set, range, now }: { chart: CustomChart; facts: Facts | null; set: DataSet | null; range: UsageRange; now: number }) {
  const { metric, by, type } = chart;
  const allowed = isAllowed(metric, by);
  const view = useMemo(() => {
    if (!facts || !allowed) return null;
    const f = filterFacts(facts, set, range, now);
    const w = dataSetWindow(set, range, now);
    return { rows: breakdown(f, metric, by, { from: w.from, to: w.to }), total: metricTotal(f, metric) };
  }, [facts, set, range, now, metric, by, allowed]);

  const m = METRICS.find(x => x.id === metric)!;
  const source = set?.name ?? RANGE_LABEL[range];
  const sub = [source, metric in TOKEN_BASIS ? `counts ${TOKEN_BASIS[metric as keyof typeof TOKEN_BASIS]}` : null].filter(Boolean).join(', ');

  let body: ReactNode;
  if (!allowed) body = <p className="hm-empty dg-pending">{m.label} cannot be split by {BREAKDOWNS.find(b => b.id === by)?.label.toLowerCase()}. Pick another breakdown.</p>;
  else if (!view) body = <div className="cc-skel" aria-busy="true" aria-label="Loading chart"><span /><span /><span /><span /><span /></div>;
  else if (view.total === 0 && view.rows.every(r => r.value === 0)) body = <p className="hm-empty dg-pending">No {m.label.toLowerCase()} in {source.toLowerCase()}.</p>;
  else {
    const rows = fold(view.rows, by), time = isTime(by), hasParts = rows.some(r => r.parts);
    const stacked = type === 'stacked' && hasParts;
    if (type === 'number' || by === 'none') body = <div className="cc-number"><b className="dg-num">{formatMetric(metric, view.total)}</b><span>{m.label}</span></div>;
    else {
      if (type === 'donut' && !time) body = <Donut rows={rows} metric={metric} total={view.total} />;
      else if (type === 'line' && time) body = <Line rows={rows} metric={metric} />;
      else if (time) body = <Columns rows={rows} metric={metric} stacked={stacked} />;
      else body = <Rows rows={rows} metric={metric} stacked={stacked} />;
      body = <>{body}<Table rows={rows} metric={metric} by={by} /></>;
    }
  }

  return (
    <Panel id={`cc-${chart.id}`} title={chart.title} scanning={Boolean(facts?.scanning)}>
      <p className="cc-sub">{sub}</p>
      {body}
    </Panel>
  );
}
