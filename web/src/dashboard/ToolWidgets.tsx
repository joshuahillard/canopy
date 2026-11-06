import { useMemo } from 'react';
import { CacheSavings, ToolTable } from './ToolCharts';
import { Panel, Pending } from './UsageWidgets';
import { useRangeLabel } from './rangeSlot';
import { cacheTotals, dailySeries, dayKey, inRange, toolRows, usageCsv, type UsageRange } from './usageMath';
import type { UsageResponse } from './usageTypes';


export function ToolsWidget({ usage, now, range, tall = false }: { usage: UsageResponse | null; now: number; range: UsageRange; tall?: boolean }) {
  // The total counts every tool; the table lists the busiest.
  const all = useMemo(() => toolRows(inRange(usage?.days ?? [], range, now), Infinity), [usage, range, now]);
  const rows = all.slice(0, tall ? 20 : 10);
  const calls = all.reduce((s, r) => s + r.calls, 0);
  const rangeLabel = useRangeLabel(range);
  return (
    <Panel id="dt-tools" info="Error rate is the share of that tool's calls that returned an error. Codex logs do not mark failed calls, so Codex tools show none." title={`Tools, ${rangeLabel}`} scanning={Boolean(usage?.scanning) && rows.length > 0}
      meta={rows.length ? `${calls.toLocaleString()} calls` : undefined}>
      {rows.length ? <ToolTable rows={rows} total={calls} /> : <Pending usage={usage} rows={tall ? 20 : 10} empty="No tool calls in this range" />}
    </Panel>
  );
}

export function CacheWidget({ usage, now, range, win }: { usage: UsageResponse | null; now: number; range: UsageRange; win?: { from: string; to: string } }) {
  const rangeLabel = useRangeLabel(range);
  const t = useMemo(() => {
    const days = inRange(usage?.days ?? [], range, now);
    const byDay = new Map(days.map(d => [d.day, d]));
    // One bar per calendar day in the range, zero on days without cache reads.
    const series = dailySeries(days, range, now, 'cost', win).map(x => Object.values(byDay.get(x.day)?.cache ?? {}).reduce((s, c) => s + c.saved, 0));
    return { ...cacheTotals(days), series };
  }, [usage, range, now, win?.from, win?.to]);
  return (
    <Panel id="dt-cache" info="Claude list prices; cache writes not subtracted." title={`Cache savings, ${rangeLabel}`} scanning={Boolean(usage?.scanning) && t.reads > 0}>
      {t.reads > 0 ? <CacheSavings {...t} /> : <Pending usage={usage} kind="tile" empty="No cache reads in this range" />}
    </Panel>
  );
}

/** Downloads daily usage per model as a CSV file. */
export function ExportCsv({ usage }: { usage: UsageResponse | null }) {
  return (
    <button type="button" className="dg-link" disabled={!usage?.days.length} title="Download tokens and estimated cost per day and model" onClick={() => {
      if (!usage) return;
      const url = URL.createObjectURL(new Blob([usageCsv(usage.days)], { type: 'text/csv' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `canopy-usage-${dayKey(Date.now())}.csv` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }}>Export CSV</button>
  );
}
