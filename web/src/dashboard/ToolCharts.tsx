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
  return (
    <div className="dt-tools-wrap">
      <Donut rows={slices} format={(v) => v.toLocaleString()} total={total} totalLabel="calls" />
      <div className="dt-tool dt-tool-head" aria-hidden>
        <span>Tool</span><span className="dt-tool-n">Calls</span><span className="dt-tool-err">Error rate</span>
      </div>
      <ol className="dt-tools" aria-label="Tool calls by tool, with error rate">
        {rows.map((r) => {
          const label = toolDisplayName(r.name);
          const sep = label.indexOf(': ');
          const words = errorRateWords(r.calls, r.errors);
          const aria = `${label}: ${r.calls.toLocaleString()} calls, ${fmtPct((r.calls / (total || 1)) * 100)} of all calls, ${words}`;
          return (
            <li key={r.name} className="dt-tool" aria-label={aria} title={`${aria}${r.errors > 0 ? ` (${r.errors.toLocaleString()} failed)` : ''}`} tabIndex={0}>
              <span className="dt-tool-name" aria-hidden>
                {sep > 0 ? <><span>{label.slice(0, sep + 1)}</span> {label.slice(sep + 2)}</> : label}
              </span>
              <span className="dt-tool-n" aria-hidden>{r.calls.toLocaleString()}</span>
              <span className={`dt-tool-err${r.errors > 0 ? ' is-err' : ''}`} aria-hidden>{words}</span>
            </li>
          );
        })}
      </ol>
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
