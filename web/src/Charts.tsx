import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { HookEvent } from './shared';

type Range = [number, number];
type Ev = Pick<HookEvent, 'ts' | 'host' | 'event' | 'tool_name'>;

export interface Bucket { t: number; 'MAIN-PC': number; 'STREAM-PC': number }

/** Counts events per host over the last `minutes` minutes ending at range[1], in buckets of `bucketMinutes`. */
export function bucketEvents(events: Ev[] | null, range: Range, minutes: number, bucketMinutes = 1): Bucket[] {
  const size = bucketMinutes * 60_000;
  const n = Math.max(1, Math.ceil(minutes / bucketMinutes));
  const end = range[1];
  const start = end - n * size;
  const out: Bucket[] = Array.from({ length: n }, (_, i) => ({ t: start + i * size, 'MAIN-PC': 0, 'STREAM-PC': 0 }));
  for (const e of events ?? []) {
    const ms = Date.parse(e.ts);
    if (!(ms >= start && ms < end)) continue;
    const b = out[Math.floor((ms - start) / size)];
    if (e.host === 'MAIN-PC' || e.host === 'STREAM-PC') b[e.host] += 1;
  }
  return out;
}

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

export function ActivityChart({ events, range, height = 220 }: { events: Ev[] | null; range: Range; height?: number }) {
  if (!events || events.length === 0) return <Empty height={height} />;
  const data = bucketEvents(events, range, 60);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
        <CartesianGrid vertical={false} stroke="var(--color-border)" />
        <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={hhmm}
          tick={TICK} axisLine={false} tickLine={false} minTickGap={40} />
        <YAxis allowDecimals={false} tick={TICK} axisLine={false} tickLine={false} />
        <Tooltip
          labelFormatter={(v) => hhmm(Number(v))}
          contentStyle={TOOLTIP}
          labelStyle={{ color: 'var(--color-text-2)', fontSize: 11 }}
          itemStyle={{ color: 'var(--color-text)', padding: 0 }}
          cursor={{ stroke: 'rgba(255,255,255,0.04)', fill: 'rgba(255,255,255,0.04)' }}
        />
        <Area type="monotone" dataKey="MAIN-PC" stroke="var(--color-main)" strokeWidth={1.5} fill="var(--color-main)" fillOpacity={0.12} isAnimationActive={false} />
        <Area type="monotone" dataKey="STREAM-PC" stroke="var(--color-stream)" strokeWidth={1.5} fill="var(--color-stream)" fillOpacity={0.12} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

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
