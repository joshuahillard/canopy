export interface HeatDay { date: string; total: number; commits: number }

export interface HeatCell { date: string; total: number; commits: number; level: number }

const WEEKS = 53;
const MONTH_GAP = 3;
const dateOf = (iso: string) => new Date(`${iso}T12:00:00`);
export const fmtDay = (iso: string) => dateOf(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const heatTitle = (c: { date: string; total: number; commits: number }) => `${fmtDay(c.date)}: ${plural(c.total, 'event')}, ${plural(c.commits, 'commit')}`;

function thresholds(values: number[]): number[] {
  const nz = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (!nz.length) return [1, 2, 3, 4];
  const q = (p: number) => nz[Math.min(nz.length - 1, Math.floor(p * nz.length))];
  return [nz[0], q(0.25), q(0.5), q(0.75)];
}
export const levelOf = (v: number, t: number[]) => (v <= 0 ? 0 : v >= t[3] ? 4 : v >= t[2] ? 3 : v >= t[1] ? 2 : 1);

/** Sunday-first week columns: padded with nulls so the first day lands on its weekday row. */
export function heatGrid(heat: HeatDay[]): { cells: (HeatCell | null)[]; months: { col: number; label: string }[] } {
  if (!heat.length) return { cells: [], months: [] };
  const t = thresholds(heat.map((h) => h.total));
  const lead = dateOf(heat[0].date).getDay();
  const cells: (HeatCell | null)[] = [...Array<null>(lead).fill(null), ...heat.map((h) => ({ ...h, level: levelOf(h.total, t) }))];
  while (cells.length < WEEKS * 7) cells.push(null);
  const months: { col: number; label: string }[] = [];
  let prev = -1, lastCol = -MONTH_GAP;
  for (let c = 0; c < WEEKS; c++) {
    const first = cells.slice(c * 7, c * 7 + 7).find((x) => x);
    if (!first) continue;
    const month = dateOf(first.date).getMonth();
    if (month !== prev && c - lastCol >= MONTH_GAP) {
      months.push({ col: c, label: dateOf(first.date).toLocaleDateString('en-US', { month: 'short' }) });
      lastCol = c;
    }
    prev = month;
  }
  return { cells, months };
}

export function Heatmap({ heat, selected, onDay, enabled }: { heat: HeatDay[]; selected: string | null; onDay: (d: string | null) => void; enabled?: (date: string) => boolean }) {
  const { cells, months } = heatGrid(heat);
  const total = heat.reduce((s, h) => s + h.total, 0);
  return (
    <div className="wg-hm">
      <div className="wg-hm-wrap">
        <div className="wg-hm-days" aria-hidden>{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <span key={d}>{d}</span>)}</div>
        <div className="wg-hm-main">
          <div className="wg-hm-months" aria-hidden>{months.map((m) => <span key={m.col} style={{ gridColumn: m.col + 1 }}>{m.label}</span>)}</div>
          <div className="wg-hm-grid" role="group" aria-label={`Activity in the last year, ${plural(total, 'event')}`}>
            {cells.map((c, i) => (c ? (
              <button key={i} type="button" className={`wg-hm-cell wg-l${c.level}`} title={heatTitle(c)} aria-label={heatTitle(c)} aria-pressed={c.date === selected}
                disabled={enabled ? !enabled(c.date) : false} onClick={() => onDay(c.date === selected ? null : c.date)} />
            ) : <div key={i} />))}
          </div>
        </div>
      </div>
    </div>
  );
}

export const HeatLegend = () => (
  <div className="wg-hm-legend" aria-hidden>
    Less{[0, 1, 2, 3, 4].map((l) => <i key={l} className={`wg-hm-cell wg-l${l}`} />)}More
  </div>
);
