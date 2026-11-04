import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtCost, fmtTokens } from '../components/homeParts';
import { modelColor, modelLabel } from './UsageCharts';
import { isSubscription } from './facts';
import type { Grain } from './usageMath';

// ---- Cost by day -----------------------------------------------------------

export type CostDay = { day: string; value: number; byModel: Record<string, number> };
type Metric = 'cost' | 'tokens';
const OTHER = 'Other';
const OVER = '__over';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDay = (day: string) => { const [, m, d] = day.split('-').map(Number); return `${MONTHS[m - 1]} ${d}`; };
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const longDay = (day: string, grain: Grain = 'day') => {
  const [y, m, d] = day.split('-').map(Number);
  if (grain === 'month') return `${MONTHS[m - 1]} ${y}`;
  if (grain === 'week') return `Week of ${MONTHS[m - 1]} ${d}, ${y}`;
  return `${WEEKDAYS[new Date(y, m - 1, d).getDay()]}, ${MONTHS[m - 1]} ${d}`;
};
const monthTick = (day: string) => { const [y, m] = day.split('-').map(Number); return `${MONTHS[m - 1]} ${String(y).slice(2)}`; };
const UNIT: Record<Grain, string> = { day: 'day', week: 'week', month: 'month' };

const TICK = { fill: 'var(--text-3)', fontSize: 12 };
const fmtMetric = (metric: Metric) => (metric === 'cost' ? fmtCost : fmtTokens);

function Empty({ height }: { height?: number }) {
  return <div className="dg-empty" style={{ height }}>No usage yet</div>;
}

type TipPayload = { dataKey?: string | number; value?: number | string; color?: string }[];

function CostTip({ active, payload, label, metric, budget, grain }: {
  active?: boolean; payload?: TipPayload; label?: string | number; metric: Metric; budget: number | null; grain: Grain;
}) {
  if (!active || !payload?.length) return null;
  const f = fmtMetric(metric);
  const axis = (v: number) => (metric === 'cost' ? `$${v >= 10 || v === 0 ? Math.round(v) : v.toFixed(v >= 1 ? 1 : 2)}` : f(v));
  const rows = payload.filter((p) => p.dataKey !== OVER && (Number(p.value) > 0 || (metric === 'cost' && isSubscription(String(p.dataKey))))).reverse();
  const total = rows.reduce((a, p) => a + Number(p.value), 0);
  const over = metric === 'cost' && budget != null && total > budget;
  return (
    <div className="dg-chart-tip">
      <div className="dg-chart-tip-h">{longDay(String(label), grain)}{metric === 'tokens' && <span className="dg-tip-date"> tokens, excl. cache reads</span>}</div>
      {rows.map((p) => (
        <div className="dg-chart-tip-row" key={String(p.dataKey)}>
          <i style={{ background: p.color }} /><span>{String(p.dataKey) === OTHER ? OTHER : modelLabel(String(p.dataKey))}</span><b>{metric === 'cost' && Number(p.value) === 0 ? 'subscription' : f(Number(p.value))}</b>
        </div>
      ))}
      <div className={`dg-chart-tip-row dg-chart-tip-total${over ? ' dg-chart-tip-over' : ''}`}>
        <span>{over ? 'Over budget' : 'Total'}</span><b>{f(total)}</b>
      </div>
    </div>
  );
}

/**
 * `fit: 'typical'` scales the axis to ordinary days (3 times the median non-zero day) so one or two
 * spikes do not flatten the rest; bars above the scale are cut at the top and listed under the chart.
 */
export function CostByDayChart({ days, metric, budget = null, height = 160, fit = 'all', grain = 'day' }: {
  days: CostDay[]; metric: Metric; budget?: number | null; height?: number; fit?: 'all' | 'typical'; grain?: Grain;
}) {
  const showBudget = metric === 'cost' && budget != null && budget > 0;
  const { data, keys, yMax } = useMemo(() => {
    const totals = new Map<string, number>();
    for (const d of days) for (const [m, v] of Object.entries(d.byModel)) totals.set(m, (totals.get(m) ?? 0) + v);
    const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m);
    const top = ranked.slice(0, 5);
    const keys = ranked.length > 5 ? [...top, OTHER] : top;
    const values = days.map((d) => d.value).filter((v) => v > 0).sort((a, b) => a - b);
    const typical = values.length >= 5 ? values[Math.floor(values.length / 2)] * 3 : Infinity;
    const highest = Math.max(...days.map((d) => d.value), 0);
    // Round the axis top to 1, 2, 2.5 or 5 times a power of ten so the 4 ticks read cleanly.
    const nice = (v: number) => { const raw = v * 1.04 || 1; const mag = 10 ** Math.floor(Math.log10(raw)); return ([1, 2, 2.5, 5, 10].find((k) => k * mag >= raw) ?? 10) * mag; };
    // Typical days scales to ordinary days, but only when that actually cuts a bar; otherwise the full scale keeps the budget in view.
    const full = Math.max(showBudget ? budget! : 0, highest, 0);
    const peak = fit === 'typical' && highest > nice(typical) ? typical : full;
    const capSize = peak * 0.02;
    const data = days.map((d) => {
      const row: Record<string, number | string> = { day: d.day };
      let other = 0;
      for (const [m, v] of Object.entries(d.byModel)) { if (top.includes(m)) row[m] = v; else other += v; }
      if (ranked.length > 5) row[OTHER] = other;
      return row;
    });
    const yMax = nice(peak);
    // The over-budget cap only on bars that fit; cut bars are listed under the chart instead.
    data.forEach((row, i) => { row[OVER] = showBudget && days[i].value > budget! && days[i].value <= yMax ? capSize : 0; });
    return { data, keys, yMax };
  }, [days, showBudget, budget, fit]);
  const above = days.filter((d) => d.value > yMax);

  if (!days.length) return <Empty height={height} />;
  const f = fmtMetric(metric);
  const axis = (v: number) => (metric === 'cost' ? `$${v >= 10 || v === 0 ? Math.round(v) : v.toFixed(v >= 1 ? 1 : 2)}` : f(v));
  const label = `${metric === 'cost' ? 'Cost' : 'Tokens, excl. cache reads,'} per ${UNIT[grain]}, ${days.length} ${UNIT[grain]}s, total ${f(days.reduce((a, d) => a + d.value, 0))}`;
  return (
    <div>
    <div role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} accessibilityLayer={false} margin={{ top: 12, right: 4, bottom: 0, left: 4 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.5} />
          <XAxis dataKey="day" tickFormatter={grain === 'month' ? monthTick : shortDay} tick={TICK} axisLine={false} tickLine={false} minTickGap={28} />
          <YAxis tickFormatter={axis} tick={TICK} axisLine={false} tickLine={false} width={Math.max(32, axis(yMax).length * 8 + 14)} ticks={[0, yMax / 4, yMax / 2, (yMax * 3) / 4, yMax]} domain={[0, yMax]} allowDataOverflow />
          <Tooltip content={<CostTip metric={metric} budget={showBudget ? budget! : null} grain={grain} />} cursor={{ fill: 'color-mix(in srgb, var(--text-3) 10%, transparent)' }} />
          {keys.map((k, i) => (
            <Bar key={k} dataKey={k} stackId="m" fill={modelColor(k)} isAnimationActive={false}
              radius={i === keys.length - 1 && !showBudget ? [2, 2, 0, 0] : 0} />
          ))}
          {showBudget && <Bar dataKey={OVER} stackId="m" fill="var(--waiting)" isAnimationActive={false} radius={[2, 2, 0, 0]} />}
          {showBudget && (
            <ReferenceLine y={budget!} stroke="var(--waiting)" strokeDasharray="4 4" strokeOpacity={0.8} ifOverflow="extendDomain"
              label={{ value: `Budget ${fmtCost(budget!)}/day`, position: 'insideTopRight', fill: 'var(--waiting)', fontSize: 12, dy: -4 }} />
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
      {above.length > 0 && (
        <p className="hm-context dg-above">Above the scale: {above.map((d) => `${grain === 'month' ? monthTick(d.day) : shortDay(d.day)} ${f(d.value)}${showBudget && d.value > budget! ? ' (over budget)' : ''}`).join(', ')}{showBudget && budget! > yMax ? `. The ${fmtCost(budget!)} budget is above the scale too.` : ''}</p>
      )}
      <p className="hm-legend dg-chart-legend">
        {keys.map((k) => <span key={k}><i className="hm-dot" style={{ background: modelColor(k) }} />{k === OTHER ? 'Other models' : modelLabel(k)}</span>)}
      </p>
    </div>
  );
}
