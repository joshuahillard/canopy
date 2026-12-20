import { fmtCost, fmtTokens } from '../components/homeParts';
import { Donut, nameColor } from './Donut';
import { errorRateWords } from './usageMath';

/** Stable categorical color per name, never per rank. */

// ---- Tool table ------------------------------------------------------------

export type ToolRow = { name: string; calls: number; errors: number };

/** 'mcp__server__tool' -> 'server: tool'; other names pass through. */
export const toolDisplayName = (name: string) => {
  const m = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(name);
  return m ? `${m[1]}: ${m[2]}` : name;
};

const fmtPct = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)}%`;

/** `total` is every call in the range, including tools past the listed rows. */
export function ToolTable({ rows, total }: { rows: ToolRow[]; total: number }) {
  if (!rows.length) return <div className="dg-empty">No tool calls yet</div>;
  // The ring shows five tools and folds the rest, listed or not, into Other, so every slice is a share of all calls.
  const listed = rows.reduce((a, r) => a + r.calls, 0);
  const top = listed >= total && rows.length <= 6 ? rows : rows.slice(0, 5);
  const rest = total - top.reduce((a, r) => a + r.calls, 0);
  const slices = [
    ...top.map((r) => ({ key: r.name, label: toolDisplayName(r.name), value: r.calls, color: nameColor(r.name) })),
    ...(rest > 0 ? [{ key: 'Other', label: 'Other', value: rest, color: 'var(--cc-other)' }] : []),
  ];
  const byName = new Map(rows.map((r) => [r.name, r]));
  const detail = (d: { key: string }) => {
    const r = byName.get(d.key);
    return r ? [`${r.calls.toLocaleString()} calls, ${fmtPct((r.calls / (total || 1)) * 100)} of all calls`, errorRateWords(r.calls, r.errors)] : [];
  };
  const failing = rows.filter((r) => r.errors > 0).sort((a, b) => b.errors / b.calls - a.errors / a.calls).slice(0, 3);
  return (
    <div className="dt-tools-wrap">
      <Donut rows={slices} format={(v) => v.toLocaleString()} total={total} totalLabel="calls" detail={detail} label="Tool calls by tool" />
      {failing.length > 0 && <p className="dt-tool-fail">{`Errors: ${failing.map((r) => `${toolDisplayName(r.name)} ${errorRateWords(r.calls, r.errors)}`).join(', ')}`}</p>}
    </div>
  );
}

// ---- Cache savings ---------------------------------------------------------

export type CacheSavingsProps = {
  /** Dollars saved by prompt caching over the period. */
  saved: number;
  /** Cache read tokens over the period. */
  reads: number;
  /** Dollars actually spent over the period. */
  cost: number;
  /** Daily dollars saved, oldest first. */
  series: number[];
};

function SavedSpark({ series, label }: { series: number[]; label: string }) {
  const H = 24, W = 100;
  if (!series.length) return null;
  const max = Math.max(...series, 0) || 1;
  // Bars stay inside their slot at any range, a year included.
  const slot = W / series.length;
  const bw = slot > 2 ? slot - 1 : slot * 0.7;
  return (
    <svg className="dt-cache-spark" role="img" aria-label={label} width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
      {series.map((v, i) => {
        const h = v > 0 ? Math.max(1, (v / max) * H) : 1;
        return <rect key={i} className={`dt-cache-bar${v > 0 ? '' : ' is-zero'}`} x={(i * W) / series.length} y={H - h} width={bw} height={h} />;
      })}
    </svg>
  );
}

export function CacheSavings({ saved, reads, cost, series }: CacheSavingsProps) {
  const without = cost + saved;
  const aria = `${fmtCost(saved)} saved on cache reads. You paid ${fmtCost(cost)}; without caching it would be about ${fmtCost(without)}. ${fmtTokens(reads)} tokens read from cache.`;
  return (
    <div className="dt-cache" role="group" aria-label={aria}>
      <div className="hm-num">{fmtCost(saved)}</div>
      <p className="hm-context">saved on cache reads</p>
      <p className="dt-cache-line">You paid <b>{fmtCost(cost)}</b>; without caching it would be about <b>{fmtCost(without)}</b></p>
      <p className="dt-cache-line">{fmtTokens(reads)} tokens read from cache</p>
      <SavedSpark series={series} label={`Daily savings over ${series.length} days`} />
    </div>
  );
}
