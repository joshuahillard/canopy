import type { ReactNode } from 'react';
import type { CloudFleet } from './types';
import { HEAT_HOURS, heatmap, lastDays, needsByDay, outcomes, runsByDay, sparkPoints, weekdayName } from './model';

export function Spark({ vals, color, w = 96, h = 32, cls = 'cl-spark' }: { vals: number[]; color: string; w?: number; h?: number; cls?: string }) {
  const { points, last } = sparkPoints(vals, w, h);
  return (
    <svg className={cls} viewBox={`0 0 ${w} ${h}`} style={{ ['--c' as string]: color }} aria-hidden>
      <polyline points={points} /><circle cx={last[0]} cy={last[1]} r={2} />
    </svg>
  );
}

const Chart = ({ title, sub, legend, children }: { title: string; sub: string; legend?: ReactNode; children: ReactNode }) => (
  <section className="cl-card cg-glass cl-ch">
    <div className="cl-t">{title}</div>
    <div className="cl-s">{sub}</div>
    {legend}
    {children}
  </section>
);
const Legend = ({ items }: { items: [string, string][] }) => (
  <div className="cl-lgd">{items.map(([n, c]) => <span key={n}><i style={{ background: c }} />{n}</span>)}</div>
);

export function CloudCharts({ fleet, now, nDays }: { fleet: CloudFleet; now: number; nDays: number }) {
  const days = lastDays(now, nDays);
  const byDay = runsByDay(fleet, days);
  const mx = Math.max(1, ...byDay.map((d) => d.total));
  const nbd = needsByDay(fleet.needs, days);
  const nmx = Math.max(0, ...nbd);
  const y = (v: number) => 92 - (v / Math.max(1, nmx)) * 80;
  const pts = nbd.map((v, i) => `${(i * 300) / Math.max(1, nbd.length - 1)},${y(v).toFixed(1)}`).join(' ');
  const out = outcomes(fleet);
  const omx = Math.max(1, ...out.map((o) => o.total));
  const waiting = fleet.needs.length;
  const grid = heatmap(fleet, now, nDays);
  const hmx = Math.max(1, ...grid.flat());
  const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const label = (d: number) => (nDays > 7 ? new Date(d).getDate().toString() : weekdayName(d));
  return (
    <div className="cl-charts">
      <Chart title="Runs per day" sub={`Last ${nDays} days, stacked by crew`} legend={<Legend items={fleet.crews.map((c): [string, string] => [c.name, c.color])} />}>
        <div className="cl-bars">
          {byDay.map((d) => (
            <div className="cl-bc" key={d.day}>
              <div className="cl-bv">{d.total}</div>
              <div className="cl-bs">
                {[...fleet.crews].reverse().filter((c) => d.byCrew[c.id]).map((c) => (
                  <i key={c.id} title={`${c.name}: ${d.byCrew[c.id]} on ${weekdayName(d.day)}`} style={{ height: `${(d.byCrew[c.id] / mx) * 100}%`, background: c.color }} />
                ))}
              </div>
              <div className="cl-bl">{label(d.day)}</div>
            </div>
          ))}
        </div>
      </Chart>
      <Chart title="Needs you at end of day" sub={`${nbd[nbd.length - 1]} today · ${nDays}-day high ${nmx}`}>
        <svg className="cl-ln" viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="Needs you per day">
          <g className="cl-grid">{[0, nmx / 2, nmx].map((k) => <line key={k} x1={0} x2={300} y1={y(k)} y2={y(k)} />)}</g>
          <polyline points={pts} />
          <circle cx={300} cy={y(nbd[nbd.length - 1])} r={4}><title>{`${nbd[nbd.length - 1]} need you today`}</title></circle>
        </svg>
        <div className="cl-axis">{days.filter((_, i) => nDays <= 7 || i % 2 === 0).map((d) => <span key={d}>{label(d)}</span>)}</div>
      </Chart>
      <Chart title="Outcomes by crew" sub={`Runs in 7 days: reported, skipped · ${waiting} open ${waiting === 1 ? 'need' : 'needs'} now, not a run outcome`} legend={<Legend items={[['Reported', 'var(--done)'], ['Skipped', 'var(--idle)']]} />}>
        {out.map((o) => (
          <div className="cl-ob" key={o.crew.id} title={`${o.crew.name}: ${o.done} reported, ${o.skipped} skipped, ${o.needs} open ${o.needs === 1 ? 'need' : 'needs'} now`}>
            <span className="cl-ob-l">{o.crew.name}</span>
            <span className="cl-ob-b">
              {([[o.done, 'var(--done)'], [o.skipped, 'var(--idle)']] as [number, string][]).filter(([n]) => n).map(([n, c]) => <i key={c} title={String(n)} style={{ width: `${(n / omx) * 100}%`, background: c }} />)}
            </span>
            <span className="cl-ob-n">{o.total}</span>
            {o.needs > 0 && <span className="cl-ob-n" style={{ width: 'auto', color: 'var(--waiting)' }}>{o.needs} open</span>}
          </div>
        ))}
      </Chart>
      <Chart title="When agents run" sub={`Runs by hour and weekday, 6 am to 9 pm, last ${nDays} days`}>
        <div className="cl-hm">
          <div className="cl-hm-d">{WD.map((d) => <span key={d}>{d}</span>)}</div>
          <div className="cl-hm-g">
            {grid.flatMap((row, d) => row.map((n, h) => (n
              ? <i key={`${d}-${h}`} title={`${WD[d]} ${HEAT_HOURS[h]}:00, ${n} ${n === 1 ? 'run' : 'runs'}`} style={{ opacity: 0.12 + (n / hmx) * 0.88 }} />
              : <i key={`${d}-${h}`} className="z" title={`${WD[d]} ${HEAT_HOURS[h]}:00, no runs`} />)))}
          </div>
          <div className="cl-hm-h">{['6 am', '9 am', 'noon', '3 pm', '6 pm', '9 pm'].map((h) => <span key={h}>{h}</span>)}</div>
        </div>
      </Chart>
    </div>
  );
}
