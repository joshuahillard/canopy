import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtCost, fmtTokens } from '../components/homeParts';
import { modelInfo } from '../models';

// ---- Model helpers ---------------------------------------------------------

const FAMILY_COLOR: [RegExp, string][] = [
  [/opus/i, 'var(--model-opus, #b49be8)'],
  [/sonnet/i, 'var(--model-sonnet, #6d91e6)'],
  [/haiku/i, 'var(--model-haiku, #7cc096)'],
  [/fable/i, 'var(--model-fable, #d98fb0)'],
  [/^(gpt|o\d|codex)/i, 'var(--model-codex, #e0a46a)'],
  [/grok/i, 'var(--stream, #6fb5bf)'],
  [/composer|cursor/i, 'var(--idle, #8e8e96)'],
];

/** Stable color per model family. */
export function modelColor(id: string): string {
  if (id === 'Other') return 'color-mix(in srgb, var(--text-3) 55%, transparent)';
  return FAMILY_COLOR.find(([re]) => re.test(id))?.[1] ?? 'var(--text-3)';
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** 'claude-opus-5-5' -> 'Opus 5.5', 'gpt-6-astra' -> 'GPT-6 Astra'. Unknown ids come back as given. */
export function modelLabel(id: string): string {
  const known = modelInfo(id);
  if (known) return known.label;
  const bare = id.replace(/\[.*\]$/, '').replace(/-\d{8}$/, '');
  const claude = /^claude-([a-z]+)-(\d+)-(\d+)$/i.exec(bare);
  if (claude) return `${cap(claude[1])} ${claude[2]}.${claude[3]}`;
  const claude1 = /^claude-([a-z]+)-(\d+)$/i.exec(bare);
  if (claude1) return `${cap(claude1[1])} ${claude1[2]}`;
  const gpt = /^gpt-([\d.]+)(?:-([a-z]+))?$/i.exec(bare);
  if (gpt) return `GPT-${gpt[1]}${gpt[2] ? ` ${cap(gpt[2])}` : ''}`;
  return id;
}

// ---- Cost by day -----------------------------------------------------------

export type CostDay = { day: string; value: number; byModel: Record<string, number> };
type Metric = 'cost' | 'tokens';
const OTHER = 'Other';
const OVER = '__over';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDay = (day: string) => { const [, m, d] = day.split('-').map(Number); return `${MONTHS[m - 1]} ${d}`; };
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const longDay = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return `${WEEKDAYS[new Date(y, m - 1, d).getDay()]}, ${MONTHS[m - 1]} ${d}`;
};

const TICK = { fill: 'var(--text-3)', fontSize: 11 };
const fmtMetric = (metric: Metric) => (metric === 'cost' ? fmtCost : fmtTokens);

function Empty({ height }: { height?: number }) {
  return <div className="dg-empty" style={{ height }}>No usage yet</div>;
}

type TipPayload = { dataKey?: string | number; value?: number | string; color?: string }[];

function CostTip({ active, payload, label, metric, budget }: {
  active?: boolean; payload?: TipPayload; label?: string | number; metric: Metric; budget: number | null;
}) {
  if (!active || !payload?.length) return null;
  const f = fmtMetric(metric);
  const axis = (v: number) => (metric === 'cost' ? `$${v >= 10 || v === 0 ? Math.round(v) : v.toFixed(v >= 1 ? 1 : 2)}` : f(v));
  const rows = payload.filter((p) => p.dataKey !== OVER && Number(p.value) > 0).reverse();
  const total = rows.reduce((a, p) => a + Number(p.value), 0);
  const over = metric === 'cost' && budget != null && total > budget;
  return (
    <div className="dg-chart-tip">
      <div className="dg-chart-tip-h">{longDay(String(label))}</div>
      {rows.map((p) => (
        <div className="dg-chart-tip-row" key={String(p.dataKey)}>
          <i style={{ background: p.color }} /><span>{String(p.dataKey) === OTHER ? OTHER : modelLabel(String(p.dataKey))}</span><b>{f(Number(p.value))}</b>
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
export function CostByDayChart({ days, metric, budget = null, height = 160, fit = 'all' }: {
  days: CostDay[]; metric: Metric; budget?: number | null; height?: number; fit?: 'all' | 'typical';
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
    const peak = Math.max(showBudget ? budget! : 0, fit === 'typical' ? Math.min(highest, typical) : highest, 0);
    const capSize = peak * 0.02;
    const data = days.map((d) => {
      const row: Record<string, number | string> = { day: d.day };
      let other = 0;
      for (const [m, v] of Object.entries(d.byModel)) { if (top.includes(m)) row[m] = v; else other += v; }
      if (ranked.length > 5) row[OTHER] = other;
      row[OVER] = showBudget && d.value > budget! ? capSize : 0;
      return row;
    });
    // Round the axis top to 1, 2, 2.5 or 5 times a power of ten so the 4 ticks read cleanly.
    const raw = peak * 1.04 || 1;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const yMax = ([1, 2, 2.5, 5, 10].find((k) => k * mag >= raw) ?? 10) * mag;
    return { data, keys, yMax };
  }, [days, showBudget, budget, fit]);
  const above = days.filter((d) => d.value > yMax);

  if (!days.length) return <Empty height={height} />;
  const f = fmtMetric(metric);
  const axis = (v: number) => (metric === 'cost' ? `$${v >= 10 || v === 0 ? Math.round(v) : v.toFixed(v >= 1 ? 1 : 2)}` : f(v));
  const label = `${metric === 'cost' ? 'Cost' : 'Tokens'} per day, ${days.length} days, total ${f(days.reduce((a, d) => a + d.value, 0))}`;
  return (
    <div role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} accessibilityLayer={false} margin={{ top: 12, right: 4, bottom: 0, left: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.5} />
          <XAxis dataKey="day" tickFormatter={shortDay} tick={TICK} axisLine={false} tickLine={false} minTickGap={28} />
          <YAxis tickFormatter={axis} tick={TICK} axisLine={false} tickLine={false} width={Math.max(32, axis(yMax).length * 7 + 6)} ticks={[0, yMax / 4, yMax / 2, (yMax * 3) / 4, yMax]} domain={[0, yMax]} allowDataOverflow />
          <Tooltip content={<CostTip metric={metric} budget={showBudget ? budget! : null} />} cursor={{ fill: 'color-mix(in srgb, var(--text-3) 10%, transparent)' }} />
          {keys.map((k, i) => (
            <Bar key={k} dataKey={k} stackId="m" fill={modelColor(k)} isAnimationActive={false}
              radius={i === keys.length - 1 && !showBudget ? [2, 2, 0, 0] : 0} />
          ))}
          {showBudget && <Bar dataKey={OVER} stackId="m" fill="var(--waiting)" isAnimationActive={false} radius={[2, 2, 0, 0]} />}
          {showBudget && (
            <ReferenceLine y={budget!} stroke="var(--waiting)" strokeDasharray="4 4" strokeOpacity={0.8} ifOverflow="extendDomain"
              label={{ value: `Budget ${fmtCost(budget!)}/day`, position: 'insideTopRight', fill: 'var(--waiting)', fontSize: 10, dy: -4 }} />
          )}
        </BarChart>
      </ResponsiveContainer>
      {above.length > 0 && (
        <p className="hm-context dg-above">Above the scale: {above.map((d) => `${shortDay(d.day)} ${f(d.value)}`).join(', ')}</p>
      )}
      <p className="hm-legend dg-chart-legend" aria-hidden>
        {keys.map((k) => <span key={k}><i className="hm-dot" style={{ background: modelColor(k) }} />{k === OTHER ? 'Other models' : modelLabel(k)}</span>)}
      </p>
    </div>
  );
}

// ---- Model table -----------------------------------------------------------

export type ModelRow = { model: string; tokens: number; cost: number; msgs: number; share: number };

function ShareBar({ share, color }: { share: number; color?: string }) {
  return <div className="dg-share" aria-hidden><i style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%`, background: color }} /></div>;
}

export function ModelTable({ rows }: { rows: ModelRow[] }) {
  if (!rows.length) return <Empty />;
  return (
    <table className="dg-table" aria-label="Usage by model">
      <colgroup><col /><col style={{ width: 72 }} /><col style={{ width: 56 }} /><col style={{ width: 64 }} /><col style={{ width: 48 }} /></colgroup>
      <thead><tr><th>Model</th><th>Share</th><th>Tokens</th><th>Cost</th><th>Msgs</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.model}>
            <td className="dg-name"><span className="dg-cell-name" title={r.model}><i style={{ background: modelColor(r.model) }} /><span>{modelLabel(r.model)}</span></span></td>
            <td className="dg-share-cell" title={`${(r.share * 100).toFixed(1)}%`}><ShareBar share={r.share} color={modelColor(r.model)} /></td>
            <td>{fmtTokens(r.tokens)}</td>
            <td>{fmtCost(r.cost)}</td>
            <td>{r.msgs.toLocaleString()}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---- Agent outcomes --------------------------------------------------------

export type AgentRow = { type: string; ok: number; failed: number };

export function AgentOutcomes({ rows }: { rows: AgentRow[] }) {
  const sorted = useMemo(() => [...rows].sort((a, b) => (b.ok + b.failed) - (a.ok + a.failed)), [rows]);
  if (!sorted.length) return <Empty />;
  return (
    <div className="dg-agents" role="list" aria-label="Agent outcomes by type">
      {sorted.map((r) => {
        const total = r.ok + r.failed;
        const pct = total ? (r.ok / total) * 100 : 0;
        return (
          <div className="dg-agent" key={r.type} role="listitem" aria-label={`${r.type}: ${pct.toFixed(0)}% ok, ${r.ok} ok, ${r.failed} failed`}>
            <span className="dg-agent-name" title={r.type}>{r.type}</span>
            <div className="dg-agent-bar" aria-hidden>
              {r.ok > 0 && <i className="dg-agent-ok" style={{ width: `${(r.ok / total) * 100}%` }} />}
              {r.failed > 0 && <i className="dg-agent-failed" style={{ width: `${(r.failed / total) * 100}%` }} />}
            </div>
            <span className="dg-agent-pct">{pct.toFixed(0)}%</span>
            <span className="dg-agent-counts"><b>{r.ok}</b> ok{r.failed > 0 && <> <span className="is-failed">{r.failed}</span> failed</>}</span>
          </div>
        );
      })}
    </div>
  );
}

// ---- Folder list -----------------------------------------------------------

export type FolderRow = { path: string; tokens: number; cost: number; share: number };

function splitPath(path: string): { head: string; tail: string } {
  const parts = path.replace(/[\\/]+$/, '').split(/[\\/]+/).filter(Boolean);
  const tail = parts.slice(-2).join('/');
  const head = parts.slice(0, -2).join('/');
  return { head: head ? `${head}/` : '', tail };
}

export function FolderList({ rows }: { rows: FolderRow[] }) {
  if (!rows.length) return <Empty />;
  return (
    <div className="dg-folders" role="list" aria-label="Usage by folder">
      {rows.map((r) => {
        const { head, tail } = splitPath(r.path);
        return (
          <div className="dg-folder" key={r.path} role="listitem">
            <span className="dg-folder-path" title={r.path}><bdi>{head}<b>{tail}</b></bdi></span>
            <ShareBar share={r.share} />
            <span className="dg-folder-n">{fmtTokens(r.tokens)}</span>
            <span className="dg-folder-n">{fmtCost(r.cost)}</span>
          </div>
        );
      })}
    </div>
  );
}

// ---- Live strip ------------------------------------------------------------

export type LiveBucket = { t: number; count: number };

export function LiveStrip({ buckets }: { buckets: LiveBucket[] }) {
  const n = buckets.length;
  const H = 28, W = 600;
  const step = n ? W / n : W;
  const bw = Math.max(1.5, step * 0.6);
  const max = Math.max(1, ...buckets.map((b) => b.count));
  const last = buckets[n - 1];
  const total = buckets.reduce((a, b) => a + b.count, 0);
  const live = !!last && last.count > 0;
  const lastX = (n - 0.5) * step;
  return (
    <div className="dg-live">
      <svg className="dg-live-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
        aria-label={`Messages in the last ${n} minutes: ${total}${live ? ', active now' : ''}`}>
        {buckets.map((b, i) => {
          const h = b.count > 0 ? Math.max(3, (b.count / max) * (H - 6)) : 2;
          return <rect key={b.t} className={`dg-live-bar${b.count > 0 ? '' : ' is-zero'}`} x={i * step + (step - bw) / 2} y={H - h} width={bw} height={h} rx={1} />;
        })}
      </svg>
      {live && <span className="dg-live-dot" aria-hidden style={{ left: `${(lastX / W) * 100}%` }} />}
      <div className="dg-live-labels" aria-hidden><span>{n} min ago</span><span>now</span></div>
    </div>
  );
}

// ---- Sparkline ------------------------------------------------------------

/** Tiny daily bars for a tile; the last bar is today. An optional dashed budget line. */
export function Sparkline({ values, budget, label, height = 36 }: { values: number[]; budget?: number | null; label: string; height?: number }) {
  const n = values.length;
  if (!n) return null;
  const max = Math.max(...values, budget ?? 0) || 1;
  const w = 100 / n;
  const y = (v: number) => height - (v / max) * (height - 2);
  return (
    <svg className="dg-spark" role="img" aria-label={label} width="100%" height={height} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
      {values.map((v, i) => (
        <rect key={i} x={i * w + w * 0.15} width={w * 0.7} y={Math.min(y(v), height - 1)} height={Math.max(1, height - y(v))}
          fill={budget && v > budget ? 'var(--waiting)' : i === n - 1 ? 'var(--accent-text)' : 'var(--text-3)'} opacity={i === n - 1 ? 1 : 0.55} />
      ))}
      {budget ? <line x1={0} x2={100} y1={y(budget)} y2={y(budget)} stroke="var(--waiting)" strokeDasharray="2 2" strokeWidth={1} vectorEffect="non-scaling-stroke" /> : null}
    </svg>
  );
}
