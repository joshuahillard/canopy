import { useMemo } from 'react';
import { HourHeatmap, MonthForecast, TopChats, type TokenKinds } from './MoreCharts';
import { Panel, Pending } from './UsageWidgets';
import { fmtCost } from '../components/homeParts';
import { factsChatRows } from './factsChats';
import { hourCells, inRange, monthToDate, sessionRows, type UsageRange } from './usageMath';
import { useRangeLabel } from './rangeSlot';
import type { Facts } from './facts';
import type { UsageResponse } from './usageTypes';

export type ChatRef = { key: string; title: string };
/** Finds the Canopy chat for a transcript id, or null when Canopy has no such chat. */
export type ChatResolver = (id: string) => ChatRef | null;

const fmtMinutes = (m: number) => (m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')} min`);
const lastTwo = (p: string) => p.split(/[\\/]+/).filter(Boolean).slice(-2).join('/');


export function HoursWidget({ usage, now, range }: { usage: UsageResponse | null; now: number; range: UsageRange }) {
  const days = useMemo(() => inRange(usage?.days ?? [], range, now), [usage, range, now]);
  const rangeLabel = useRangeLabel(range);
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
    <Panel id="dm-hours" title={`When agents work, ${rangeLabel}`} scanning={Boolean(usage?.scanning && any)}>
      {any ? <HourHeatmap cells={cells} format={fmtMinutes} summary={<span className="dg-summary"><span>Busiest hour: <b>{dayName}, {hourName(peak.h)}</b></span></span>} />
        : <Pending usage={usage} kind="heat" empty="No agent activity in this range" />}
    </Panel>
  );
}

export function TopChatsWidget({ usage, now, range, resolve, onOpen, tall = false, facts = null }: {
  usage: UsageResponse | null; now: number; range: UsageRange; resolve: ChatResolver; onOpen: (key: string) => void; tall?: boolean;
  /** Optional: when it carries the token split, the hover shows tokens by kind. */
  facts?: Facts | null;
}) {
  const rangeLabel = useRangeLabel(range);
  const kinds = useMemo(() => {
    if (!facts || facts.derived) return null;
    const out = new Map<string, TokenKinds>();
    for (const r of facts.rows) {
      const k = out.get(r.session) ?? { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
      k.input += r.input; k.output += r.output; k.cacheWrite += r.cacheWrite; k.cacheRead += r.cacheRead;
      out.set(r.session, k);
    }
    return out;
  }, [facts]);
  const rows = useMemo(() => {
    const limit = tall ? 16 : 8;
    const base = facts
      ? factsChatRows(facts, range, now, limit).map(r => ({ ...r, title: r.title ?? undefined }))
      : sessionRows(inRange(usage?.days ?? [], range, now), limit).map(r => ({ ...r, project: '', title: undefined as string | undefined }));
    return base.map(r => {
      const chat = resolve(r.id);
      const where = r.project || lastTwo(r.folder) || 'unknown folder';
      return {
        ...r,
        title: chat?.title ?? r.title ?? `${r.engine === 'codex' ? 'Codex' : 'Claude'} chat in ${where}`,
        project: where,
        openable: Boolean(chat),
        kinds: kinds?.get(r.id),
      };
    });
  }, [usage, facts, range, now, resolve, tall, kinds]);
  const keys = useMemo(() => new Map(rows.map(r => [r.id, resolve(r.id)?.key])), [rows, resolve]);
  return (
    <Panel id="dm-chats" title={`Most expensive chats, ${rangeLabel}`} scanning={Boolean(usage?.scanning && rows.length)}>
      {rows.length ? <TopChats rows={rows} onOpen={(id) => { const k = keys.get(id); if (k) onOpen(k); }} />
        : <Pending usage={usage} kind="chats" rows={tall ? 16 : 8} empty="No chats in this range" />}
    </Panel>
  );
}

export function MonthWidget({ usage, now, budget }: { usage: UsageResponse | null; now: number; budget: number | null }) {
  const m = useMemo(() => monthToDate(usage?.days ?? [], now), [usage, now]);
  const month = new Date(now).toLocaleDateString([], { month: 'long' });
  const overDays = budget ? m.series.filter((v) => v > budget).length : 0;
  return (
    <Panel id="dm-month" info="The projection adds the rest of the month at your 30-day daily average." title={`${month} so far`} scanning={Boolean(usage?.scanning && usage.days.length)} meta={budget ? `Budget ${fmtCost(budget * m.daysInMonth)} (${fmtCost(budget)} a day)` : 'No budget set'}>
      {usage && usage.days.length > 0 ? (
        <>
          <MonthForecast spent={m.spent} projected={m.projected} daysElapsed={m.daysElapsed} daysInMonth={m.daysInMonth} series={m.series} budget={budget ? budget * m.daysInMonth : null} />
          <div className="hm-stats dm-month-stats">
            <span><b>{fmtCost(m.dailyAverage)}</b> a day over the 30 days before today</span>
            <span><b>{fmtCost(m.lastMonth)}</b> last month</span>
            {budget != null && <span style={{ color: overDays ? 'var(--waiting)' : undefined }}><b style={{ color: 'inherit' }}>{overDays}</b> day{overDays === 1 ? '' : 's'} over the daily budget</span>}
          </div>
        </>
      ) : <Pending usage={usage} kind="tile" empty="No cost this month yet" />}
    </Panel>
  );
}
