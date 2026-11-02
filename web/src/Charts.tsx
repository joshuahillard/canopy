import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { HookEvent } from './shared';

type Ev = Pick<HookEvent, 'ts' | 'host' | 'event' | 'tool_name'>;

function Empty({ height }: { height?: number }) {
  return (
    <div style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-text-3)', fontSize: 13 }}>
      No activity yet
    </div>
  );
}

const TICK = { fill: 'var(--color-text-3)', fontSize: 11 };
const TOOLTIP = {
  background: 'rgba(24,24,27,0.72)',
  backdropFilter: 'blur(12px) saturate(140%)',
  border: '1px solid var(--color-border)',
  borderRadius: 8,
  boxShadow: '0 8px 24px rgba(0,0,0,0.24)',
  fontSize: 11,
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

export function ToolMix({ events, limit = 6 }: { events: Ev[] | null; limit?: number }) {
  const counts = new Map<string, number>();
  for (const e of events ?? []) {
    if (e.event === 'PreToolUse' && e.tool_name) counts.set(e.tool_name, (counts.get(e.tool_name) ?? 0) + 1);
  }
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
  if (rows.length === 0) return <Empty />;
  const max = rows[0][1];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {rows.map(([name, n]) => (
        <div key={name} style={{ display: 'grid', gridTemplateColumns: '96px 1fr 40px', alignItems: 'center', gap: 12, fontSize: 13, color: 'var(--color-text-2)' }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
          <div style={{ height: 8, borderRadius: 999, background: 'var(--color-surface-2)' }}>
            <div style={{ width: `${(n / max) * 100}%`, height: '100%', borderRadius: 999, background: 'var(--color-accent)' }} />
          </div>
          <span style={{ textAlign: 'right' }}>{n}</span>
        </div>
      ))}
    </div>
  );
}

export interface HomeBucket { t: number; byHost: Record<string, number> }

/** Hosts present in the buckets with their event totals, in name order so each host keeps its color and line style between polls. */
export function hostTotals(data: HomeBucket[]): [string, number][] {
  const totals = new Map<string, number>();
  for (const b of data) for (const [h, n] of Object.entries(b.byHost)) totals.set(h, (totals.get(h) ?? 0) + n);
  return [...totals.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

/** Stroke color for the host at `rank` in hostTotals order. Rank 0 draws solid, the rest dashed. */
const HOST_COLORS = ['var(--main)', 'var(--stream)', 'var(--waiting)', 'var(--done)', 'var(--text-2)'];
const HOST_DASHES = [undefined, '5 4', '2 3', '8 3 2 3', '1 3'];
export const hostColor = (rank: number) => HOST_COLORS[rank % HOST_COLORS.length];
/** Line pattern per host; the first host is solid. */
export const hostDash = (rank: number) => HOST_DASHES[rank % HOST_DASHES.length];

/** Sums one-minute buckets into `size`-minute buckets. */
function rebucket(data: HomeBucket[], size: number): HomeBucket[] {
  const out: HomeBucket[] = [];
  for (let i = 0; i < data.length; i += size) {
    const g = data.slice(i, i + size);
    const byHost: Record<string, number> = {};
    for (const x of g) for (const [h, n] of Object.entries(x.byHost)) byHost[h] = (byHost[h] ?? 0) + n;
    out.push({ t: g[0].t, byHost });
  }
  return out;
}

/** Tail for Home activity legend: distinguishes probe failure, idle host, and no probe data. */
export function activityLegendSuffix(probe: { ok: boolean } | undefined, eventSum: number): string {
  if (!probe) return ': No data';
  if (!probe.ok) return ': Offline';
  if (eventSum > 0) return '';
  return ': Idle';
}

/** Per-host area chart for Home. 5-minute buckets, soft monotone curves, quiet axes, no animation on updates. */
export function HostActivityChart({ data, height = 160 }: { data: HomeBucket[]; height?: number }) {
  const d = rebucket(data, 5);
  const hosts = hostTotals(data).filter(([, n]) => n > 0);
  const label = `Activity, last 2 hours: ${hosts.length ? hosts.map(([h, n]) => `${h} ${n} events`).join(', ') : 'no events'}`;
  const step = 30 * 60_000;
  const ticks: number[] = [];
  if (d.length) for (let t = Math.ceil(d[0].t / step) * step; t <= d[d.length - 1].t; t += step) ticks.push(t);
  return (
    <div role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={d} accessibilityLayer={false} tabIndex={-1} margin={{ top: 20, right: 4, bottom: 0, left: 4 }}>
          <defs>
            {hosts.map((_, rank) => (
              <linearGradient key={rank} id={`hmHost${rank}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={hostColor(rank)} stopOpacity={0.22} /><stop offset="100%" stopColor={hostColor(rank)} stopOpacity={0} /></linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.5} />
          <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} ticks={ticks} tickFormatter={hhmm} tick={TICK} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tickCount={3} tick={TICK} axisLine={false} tickLine={false} width={36}
            label={{ value: 'events per 5 min', position: 'insideTopLeft', offset: -16, dx: 28, ...TICK }} />
          <Tooltip labelFormatter={(v) => hhmm(Number(v))} contentStyle={TOOLTIP} labelStyle={{ color: 'var(--text-2)', fontSize: 11 }}
            itemStyle={{ color: 'var(--text)', padding: 0 }} cursor={{ stroke: 'var(--border)' }} />
          {hosts.map(([host], rank) => (
            <Area key={host} type="monotone" name={host} dataKey={(b: HomeBucket) => b.byHost[host] ?? 0} stroke={hostColor(rank)}
              strokeDasharray={hostDash(rank)} strokeWidth={1.5} fill={`url(#hmHost${rank})`} isAnimationActive={false} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Thin right-aligned bars: 6px wide, 4px gap, rounded tops, last 8 samples, scaled to the max. */
export function ThinBars({ values, color, width = 96, height = 44 }: { values: number[]; color: string; width?: number; height?: number }) {
  const v = values.slice(-8), max = Math.max(...v, 1), bw = 6, gap = 4;
  const x0 = width - (v.length * bw + (v.length - 1) * gap);
  return (
    <svg className="hm-spark" width={width} height={height} aria-hidden>
      {v.map((x, i) => { const h = Math.max(4, (x / max) * height); return <rect key={i} x={x0 + i * (bw + gap)} y={height - h} width={bw} height={h} rx={2} fill={color} />; })}
    </svg>
  );
}

/** Small tile chart from a rolling history. Draws nothing under 2 samples. */
export function TrendChart({ values, color, kind, width = 96, height = 44 }: { values: number[]; color: string; kind: 'area' | 'line' | 'bars'; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1), min = kind === 'bars' ? 0 : Math.min(...values);
  const span = Math.max(max - min, 1e-9), pad = 2;
  if (kind === 'bars') return <ThinBars values={values} color={color} width={width} height={height} />;
  const pts = values.map((x, i) => [pad + (i * (width - 2 * pad)) / (values.length - 1), height - pad - ((x - min) / span) * (height - 2 * pad - 4) - 2] as const);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const fill = `M${pts[0][0].toFixed(1)},${height} L${line.replace(/ /g, ' L')} L${pts[pts.length - 1][0].toFixed(1)},${height} Z`;
  return (
    <svg className="hm-spark" width={width} height={height} aria-hidden>
      <path d={fill} fill={color} fillOpacity={kind === 'area' ? 0.22 : 0.1} />
      <polyline points={line} fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
