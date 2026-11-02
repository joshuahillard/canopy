import { useMemo } from 'react';
import { HourHeatmap, MonthForecast, TopChats } from './MoreCharts';
import { Panel } from './UsageWidgets';
import { fmtCost } from '../components/homeParts';
import { hourCells, inRange, monthToDate, RANGE_LABEL, sessionRows, type UsageRange } from './usageMath';
import type { UsageResponse } from './usageTypes';

export type ChatRef = { key: string; title: string };
/** Finds the Canopy chat for a transcript id, or null when Canopy has no such chat. */
export type ChatResolver = (id: string) => ChatRef | null;

const fmtMinutes = (m: number) => (m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')} min`);
const lastTwo = (p: string) => p.split(/[\\/]+/).filter(Boolean).slice(-2).join('/');

function Waiting({ usage, empty }: { usage: UsageResponse | null; empty: string }) {
  return <p className="hm-empty dg-pending">{!usage ? 'Reading usage history...' : usage.scanning ? 'Reading usage history. Numbers fill in as the scan runs.' : empty}</p>;
}

export function HoursWidget({ usage, now, range }: { usage: UsageResponse | null; now: number; range: UsageRange }) {
  const days = useMemo(() => inRange(usage?.days ?? [], range, now), [usage, range, now]);
  const cells = useMemo(() => hourCells(days), [days]);
  const any = cells.some(r => r.some(v => v > 0));
  const peak = useMemo(() => {
    let best = { d: 0, h: 0, v: 0 };
    cells.forEach((r, d) => r.forEach((v, h) => { if (v > best.v) best = { d, h, v }; }));
    return best;
  }, [cells]);
  const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  const dayName = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][peak.d];
  return (
    <Panel id="dm-hours" title={`When agents work, ${RANGE_LABEL[range].toLowerCase()}`} scanning={Boolean(usage?.scanning && any)}>
      {any ? <HourHeatmap cells={cells} format={fmtMinutes} summary={<span className="dg-summary"><span>Busiest hour: <b>{dayName}, {hourName(peak.h)}</b></span></span>} />
        : <Waiting usage={usage} empty="No agent activity in this range" />}
    </Panel>
  );
}

export function TopChatsWidget({ usage, now, range, resolve, onOpen }: {
  usage: UsageResponse | null; now: number; range: UsageRange; resolve: ChatResolver; onOpen: (key: string) => void;
}) {
  const rows = useMemo(() => sessionRows(inRange(usage?.days ?? [], range, now)).map(r => {
    const chat = resolve(r.id);
    return {
      ...r,
      title: chat?.title ?? `${r.engine === 'codex' ? 'Codex' : 'Claude'} chat in ${lastTwo(r.folder) || 'unknown folder'}`,
      openable: Boolean(chat),
    };
  }), [usage, range, now, resolve]);
  const keys = useMemo(() => new Map(rows.map(r => [r.id, resolve(r.id)?.key])), [rows, resolve]);
  return (
    <Panel id="dm-chats" title={`Most expensive chats, ${RANGE_LABEL[range].toLowerCase()}`} scanning={Boolean(usage?.scanning && rows.length)}>
      {rows.length ? <TopChats rows={rows} onOpen={(id) => { const k = keys.get(id); if (k) onOpen(k); }} />
        : <Waiting usage={usage} empty="No chats in this range" />}
    </Panel>
  );
}

export function MonthWidget({ usage, now, budget }: { usage: UsageResponse | null; now: number; budget: number | null }) {
  const m = useMemo(() => monthToDate(usage?.days ?? [], now), [usage, now]);
  const month = new Date(now).toLocaleDateString([], { month: 'long' });
  const overDays = budget ? m.series.filter((v) => v > budget).length : 0;
  return (
    <Panel id="dm-month" title={`${month} so far`} scanning={Boolean(usage?.scanning && usage.days.length)} meta={budget ? `Budget ${fmtCost(budget * m.daysInMonth)} (${fmtCost(budget)} a day)` : 'Set a daily budget on the cost chart'}>
      {usage && !(usage.scanning && !usage.days.length) ? (
        <>
          <MonthForecast spent={m.spent} projected={m.projected} daysElapsed={m.daysElapsed} daysInMonth={m.daysInMonth} series={m.series} budget={budget ? budget * m.daysInMonth : null} />
          <div className="hm-stats dm-month-stats">
            <span><b>{fmtCost(m.dailyAverage)}</b> a day, last 30 days</span>
            <span><b>{fmtCost(m.lastMonth)}</b> last month</span>
            {budget != null && <span style={{ color: overDays ? 'var(--waiting)' : undefined }}><b style={{ color: 'inherit' }}>{overDays}</b> day{overDays === 1 ? '' : 's'} over the daily budget</span>}
          </div>
          <p className="hm-context dg-basis">The projection adds the rest of the month at your 30-day daily average.</p>
        </>
      ) : <Waiting usage={usage} empty="" />}
    </Panel>
  );
}
