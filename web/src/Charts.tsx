import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { HookEvent } from './shared';
import { hostColor } from './machines';

type Ev = Pick<HookEvent, 'ts' | 'host' | 'event' | 'tool_name'>;

function Empty({ height }: { height?: number }) {
  return (
    <div style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-text-3)', fontSize: 13 }}>
      No activity yet
    </div>
  );
}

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


