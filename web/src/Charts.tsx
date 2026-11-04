import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useState } from 'react';
import { hostColor } from './machines';

const TICK = { fill: 'var(--color-text-3)', fontSize: 12 };
const TOOLTIP = {
  background: 'var(--overlay)',
  backdropFilter: 'var(--overlay-filter)',
  border: '1px solid var(--color-border)',
  borderRadius: 8,
  boxShadow: 'var(--overlay-shadow)',
  fontSize: 12,
  padding: '4px 8px',
};

const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

export function Sparkline({ values, color, width = 80, height = 24 }: { values: number[]; color: string; width?: number; height?: number }) {
  if (values.length < 2) return <svg width={width} height={height} aria-hidden />;
  const max = Math.max(...values, 1);
  const pad = 2;
  const pts = values
    .map((v, i) => `${(pad + (i * (width - 2 * pad)) / (values.length - 1)).toFixed(1)},${(height - pad - (v / max) * (height - 2 * pad)).toFixed(1)}`)
    .join(' ');
  return (
    <svg width={width} height={height} aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}


/** One minute of Home activity: `t` plus an event count per configured host name. */
export type HomeBucket = { t: number } & Record<string, number>;

/** Sums one-minute buckets into `size`-minute buckets. */
function rebucket(data: HomeBucket[], hosts: string[], size: number): HomeBucket[] {
  const out: HomeBucket[] = [];
  for (let i = 0; i < data.length; i += size) {
    const g = data.slice(i, i + size);
    out.push(Object.assign({ t: g[0].t }, ...hosts.map(h => ({ [h]: g.reduce((a, x) => a + x[h], 0) }))));
  }
  return out;
}


/** Per-host area chart for Home, local machine solid and the rest dashed. 5-minute buckets, soft monotone curves, quiet axes, no animation on updates. */
export function HostActivityChart({ data, hosts, height = 240 }: { data: HomeBucket[]; hosts: string[]; height?: number }) {
  const d = rebucket(data, hosts, 5);
  const sum = (h: string) => data.reduce((a, x) => a + x[h], 0);
  const label = `Activity, last 2 hours: ${hosts.map(h => `${h} ${sum(h)} events`).join(', ')}`;
  const step = 30 * 60_000;
  const ticks: number[] = [];
  if (d.length) for (let t = Math.ceil(d[0].t / step) * step; t <= d[d.length - 1].t; t += step) ticks.push(t);
  return (
    <div role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={d} accessibilityLayer={false} tabIndex={-1} margin={{ top: 24, right: 8, bottom: 0, left: 4 }}>
          <defs>
            {hosts.map((h, i) => <linearGradient key={h} id={`hm${i}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={hostColor(h)} stopOpacity={0.22} /><stop offset="100%" stopColor={hostColor(h)} stopOpacity={0} /></linearGradient>)}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.5} />
          <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} ticks={ticks} tickFormatter={hhmm} tick={TICK} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tickCount={4} tick={TICK} axisLine={false} tickLine={false} width={40} />
          <Tooltip labelFormatter={(v) => hhmm(Number(v))} contentStyle={TOOLTIP} labelStyle={{ color: 'var(--text-2)', fontSize: 12 }}
            itemStyle={{ color: 'var(--text)', padding: 0 }} cursor={{ stroke: 'var(--border)' }} />
          {hosts.map((h, i) => sum(h) > 0 && <Area key={h} type="monotone" dataKey={h} stroke={hostColor(h)} strokeDasharray={i ? '5 4' : undefined} strokeWidth={1.5} fill={`url(#hm${i})`} isAnimationActive={false} />)}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}



/** Stable palette color for a named entity, so color follows the entity and never its rank. */
export const nameColor = (name: string) => `var(--cc-${([...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 7) + 1})`;

export type DonutRow = { key: string; label: string; value: number; color: string };

/** Pie of parts of a whole: a ring with 2px gaps, the hovered or focused part in the center, a legend with percents. Rows past `max` fold into Other. */
export function Donut({ rows, format, total, totalLabel = 'total', size = 120, max = 6 }: { rows: DonutRow[]; format: (v: number) => string; total?: number; totalLabel?: string; size?: number; max?: number }) {
  const [at, setAt] = useState<number | null>(null);
  const sorted = rows.filter(r => r.value > 0).sort((a, b) => b.value - a.value);
  const shown = sorted.length > max
    ? [...sorted.slice(0, max - 1), { key: 'Other', label: 'Other', value: sorted.slice(max - 1).reduce((n, r) => n + r.value, 0), color: 'var(--cc-other)' }]
    : sorted;
  const sum = shown.reduce((n, r) => n + r.value, 0);
  const pct = (v: number) => `${Math.round((v / (sum || 1)) * 100)}%`;
  const R = 38, C = 2 * Math.PI * R, gap = shown.length > 1 ? 1.6 : 0;
  const hot = at === null ? null : shown[at];
  const center = hot ? pct(hot.value) : format(total ?? sum);
  let acc = 0;
  return (
    <div className="cc-donut">
      <div className="cc-ring" style={{ width: size, height: size }}>
        <svg viewBox="0 0 100 100" role="presentation" onMouseLeave={() => setAt(null)}>
          {!sum && <circle cx="50" cy="50" r={R} fill="none" stroke="var(--border)" strokeWidth="14" />}
          {shown.map((r, i) => {
            const len = (r.value / sum) * C, start = acc;
            acc += len;
            return <circle key={r.key} cx="50" cy="50" r={R} fill="none" stroke={r.color} strokeWidth="14" strokeDasharray={`${Math.max(0, len - gap)} ${C}`} strokeDashoffset={-start} transform="rotate(-90 50 50)"
              tabIndex={0} aria-label={`${r.label}: ${format(r.value)}, ${pct(r.value)}`} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} />;
          })}
        </svg>
        <div className="cc-center">
          <b className="dg-num" style={{ fontSize: Math.min(20, size / 8, size / center.length) }}>{center}</b>
          <span className="dg-trunc">{hot ? hot.label : sum ? totalLabel : 'Empty'}</span>
        </div>
      </div>
      {shown.length > 1 && <ul className="cc-legend">{shown.map(r => <li key={r.key}><i style={{ background: r.color }} /><span className="dg-trunc">{r.label}</span><b className="dg-num">{format(r.value)} · {pct(r.value)}</b></li>)}</ul>}
    </div>
  );
}
