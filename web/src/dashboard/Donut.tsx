import { useId, useState } from 'react';

/** Stable palette color for a named entity, so color follows the entity and never its rank. */
export const nameColor = (name: string) => `var(--cc-${([...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 7) + 1})`;

/** `note` keeps a zero row in the legend with that word in place of its value (a subscription group costs $0 but is not empty). */
export type DonutRow = { key: string; label: string; value: number; color: string; note?: string; pick?: boolean };

/** Pie of parts of a whole: a ring with 2px gaps, the hovered or focused part in the center, a legend with percents. Rows past `max` fold into Other.
 * `detail` adds hover lines for a part; `onPick` makes its slice and legend row open it (Other is never picked). */
export function Donut({ rows, format, total, totalLabel = 'total', size = 120, max = 6, detail, onPick, pickHint, label }: {
  rows: DonutRow[]; format: (v: number) => string; total?: number; totalLabel?: string; size?: number; max?: number;
  detail?: (r: DonutRow) => string[]; onPick?: (r: DonutRow) => void; pickHint?: string; label?: string;
}) {
  const [at, setAt] = useState<number | null>(null);
  const tipId = useId();
  const sorted = rows.filter(r => r.value > 0).sort((a, b) => b.value - a.value);
  const shown = sorted.length > max
    ? [...sorted.slice(0, max - 1), { key: 'Other', label: 'Other', value: sorted.slice(max - 1).reduce((n, r) => n + r.value, 0), color: 'var(--cc-other)' }]
    : sorted;
  const sum = shown.reduce((n, r) => n + r.value, 0);
  const listed = [...shown, ...rows.filter(r => !(r.value > 0) && r.note)];
  const pct = (v: number) => `${Math.round((v / (sum || 1)) * 100)}%`;
  const R = 38, C = 2 * Math.PI * R, gap = shown.length > 1 ? 1.6 : 0;
  const hot = at === null ? null : shown[at];
  const center = hot ? pct(hot.value) : format(total ?? sum);
  const pickable = (r: DonutRow) => onPick && r.key !== 'Other' && r.pick !== false;
  const lines = hot && detail && hot.key !== 'Other' ? detail(hot) : null;
  const hover = (i: number) => ({ onMouseEnter: () => setAt(i), onFocus: () => setAt(i), onBlur: () => setAt(null), 'aria-describedby': lines && at === i ? tipId : undefined });
  let acc = 0;
  return (
    <div className="cc-donut">
      <div className="cc-ring" style={{ width: size, height: size }}>
        <svg viewBox="0 0 100 100" role="presentation" onMouseLeave={() => setAt(null)}>
          {!sum && <circle cx="50" cy="50" r={R} fill="none" stroke="var(--border)" strokeWidth="14" />}
          {shown.map((r, i) => {
            const len = (r.value / sum) * C, start = acc;
            acc += len;
            const pick = pickable(r) ? () => onPick!(r) : undefined;
            return <circle key={r.key} data-slice={r.key} cx="50" cy="50" r={R} fill="none" stroke={r.color} strokeWidth="14" strokeDasharray={`${Math.max(0, len - gap)} ${C}`} strokeDashoffset={-start} transform="rotate(-90 50 50)"
              tabIndex={0} role={pick ? 'button' : 'img'} style={pick ? { cursor: 'pointer' } : undefined} aria-label={`${r.label}: ${format(r.value)}, ${pct(r.value)}`} {...hover(i)}
              onClick={pick} onKeyDown={pick && (e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } })} />;
          })}
        </svg>
        <div className="cc-center">
          <b className="dg-num" style={{ fontSize: Math.max(12, Math.min(20, size / 8, size / center.length)) }}>{center}</b>
          <span className="dg-trunc">{hot ? hot.label : listed.length ? totalLabel : 'Empty'}</span>
        </div>
      </div>
      {listed.length > 0 && (
        <ul className="cc-legend" aria-label={label} onMouseLeave={() => setAt(null)}>{listed.map((r, i) => {
          const body = <><i style={{ background: r.color }} /><span className="dg-trunc">{r.label}</span><b className="dg-num">{r.value > 0 ? `${format(r.value)} · ${pct(r.value)}` : r.note}</b></>;
          return <li key={r.key} data-row={r.key} data-hot={at === i || undefined}>
            {pickable(r) ? <button type="button" className="cc-leg-btn" {...hover(i)} onClick={() => onPick!(r)}>{body}</button>
              : detail ? <span className="cc-leg-btn" tabIndex={0} {...hover(i)}>{body}</span> : body}
          </li>;
        })}</ul>
      )}
      {lines && <div id={tipId} role="tooltip" className="cc-detail"><b>{hot!.label}</b>{lines.map(l => <span key={l}>{l}</span>)}{pickable(hot!) && pickHint && <span className="cc-detail-hint">{pickHint}</span>}</div>}
    </div>
  );
}
