import { useMemo } from 'react';
import { fmtCost, fmtModelCost, fmtTokens } from '../components/homeParts';
import { modelInfo } from '../models';
import { isSubscription } from './facts';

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

export type { CostDay } from './CostChart';

/** A model's cost cell: Codex and GPT run on a subscription, so $0 reads "subscription". */
export const costText = (model: string, cost: number, engine?: string) => (cost === 0 && isSubscription(model, engine) ? 'subscription' : fmtModelCost(model, cost));

/** One line under any table of /api/usage tokens. */
export function TokenBasis({ text = 'Tokens: input, output and cache writes, excl. cache reads. Cost includes cache reads.' }: { text?: string }) {
  return <p className="dg-basis">{text}</p>;
}

function Empty({ height }: { height?: number }) {
  return <div className="dg-empty" style={{ height }}>No usage yet</div>;
}

// ---- Model table -----------------------------------------------------------

export type ModelRow = { model: string; tokens: number; cost: number; msgs: number; share: number };

function ShareBar({ share, color }: { share: number; color?: string }) {
  return <div className="dg-share" aria-hidden><i style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%`, background: color }} /></div>;
}

export function ModelBars({ rows }: { rows: ModelRow[] }) {
  if (!rows.length) return <Empty />;
  const max = Math.max(...rows.map((r) => r.tokens), 1);
  return (
    <div className="dg-folders no-cost" role="list" aria-label="Tokens by model">
      {rows.map((r) => (
        <div key={r.model} role="listitem" className="dg-folder">
          <span className="dg-cell-name" title={r.model}><i style={{ background: modelColor(r.model) }} /><span>{modelLabel(r.model)}</span></span>
          <ShareBar share={r.tokens / max} color={modelColor(r.model)} />
          <span className="dg-folder-n">{fmtTokens(r.tokens)}</span>
        </div>
      ))}
    </div>
  );
}

export function ModelTable({ rows }: { rows: ModelRow[] }) {
  if (!rows.length) return <Empty />;
  return (
    <table className="dg-table" aria-label="Usage by model">
      <colgroup><col /><col style={{ width: 64 }} /><col style={{ width: 56 }} /><col style={{ width: 86 }} /><col style={{ width: 48 }} /></colgroup>
      <thead><tr><th>Model</th><th>Share</th><th title="Input, output and cache writes; excludes cache reads">Tokens</th><th>Cost</th><th>Msgs</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.model}>
            <td className="dg-name"><span className="dg-cell-name" title={r.model}><i style={{ background: modelColor(r.model) }} /><span>{modelLabel(r.model)}</span></span></td>
            <td className="dg-share-cell" title={`${(r.share * 100).toFixed(1)}%`}><ShareBar share={r.share} color={modelColor(r.model)} /></td>
            <td>{fmtTokens(r.tokens)}</td>
            <td>{costText(r.model, r.cost)}</td>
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

export type FolderRow = { path: string; tokens: number; cost: number; share: number; subscription?: boolean };

function splitPath(path: string): { head: string; tail: string } {
  const parts = path.replace(/[\\/]+$/, '').split(/[\\/]+/).filter(Boolean);
  const tail = parts.slice(-2).join('/');
  const head = parts.slice(0, -2).join('/');
  return { head: head ? `${head}/` : '', tail };
}

export function FolderList({ rows, showCost = true }: { rows: FolderRow[]; showCost?: boolean }) {
  if (!rows.length) return <Empty />;
  return (
    <div className={showCost ? "dg-folders" : "dg-folders no-cost"} role="list" aria-label="Usage by folder">
      {rows.map((r) => {
        const { head, tail } = splitPath(r.path);
        return (
          <div className="dg-folder" key={r.path} role="listitem">
            <span className="dg-folder-path" title={r.path}><bdi>{head}<b>{tail}</b></bdi></span>
            <ShareBar share={r.share} />
            <span className="dg-folder-n">{fmtTokens(r.tokens)}</span>
            {showCost && <span className="dg-folder-n">{r.subscription ? 'subscription' : fmtCost(r.cost)}</span>}
          </div>
        );
      })}
    </div>
  );
}

// ---- Live strip ------------------------------------------------------------

export type LiveBucket = { t: number; count: number };

export function LiveStrip({ buckets, title }: { buckets: LiveBucket[]; title?: string }) {
  const n = buckets.length;
  const H = 120, W = 600;
  const step = n ? W / n : W;
  const bw = Math.max(1.5, step * 0.6);
  const max = Math.max(1, ...buckets.map((b) => b.count));
  const last = buckets[n - 1];
  const total = buckets.reduce((a, b) => a + b.count, 0);
  const live = !!last && last.count > 0;
  const lastX = (n - 0.5) * step;
  const mid = Math.round(n / 2);
  return (
    <div className="dg-live" title={title}>
      <div className="dg-live-plot">
        <div className="dg-live-y" aria-hidden><span>{max}</span><span>0</span></div>
        <div className="dg-live-area">
          <svg className="dg-live-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
            aria-label={`Messages in the last ${n} minutes: ${total}${live ? ', active now' : ''}`}>
            <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="dg-live-grid" vectorEffect="non-scaling-stroke" />
            {buckets.map((b, i) => {
              const h = b.count > 0 ? Math.max(4, (b.count / max) * (H - 6)) : 2;
              return <rect key={b.t} className={`dg-live-bar${b.count > 0 ? '' : ' is-zero'}`} x={i * step + (step - bw) / 2} y={H - h} width={bw} height={h} rx={1} />;
            })}
          </svg>
          {live && <span className="dg-live-dot" aria-hidden style={{ left: `${(lastX / W) * 100}%` }} />}
        </div>
      </div>
      <div className="dg-live-labels" aria-hidden><span>{`${n} min ago`}</span><span>{`${mid} min ago`}</span><span>now</span></div>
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
