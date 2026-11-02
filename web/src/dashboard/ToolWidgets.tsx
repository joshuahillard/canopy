import { useMemo } from 'react';
import { CacheSavings, ToolTable } from './ToolCharts';
import { Panel } from './UsageWidgets';
import { cacheTotals, dailySeries, inRange, RANGE_LABEL, toolRows, usageCsv, type UsageRange } from './usageMath';
import type { UsageResponse } from './usageTypes';

function Waiting({ usage, empty }: { usage: UsageResponse | null; empty: string }) {
  return <p className="hm-empty dg-pending">{!usage ? 'Reading usage history...' : usage.scanning ? 'Reading usage history. Numbers fill in as the scan runs.' : empty}</p>;
}

export function ToolsWidget({ usage, now, range }: { usage: UsageResponse | null; now: number; range: UsageRange }) {
  const rows = useMemo(() => toolRows(inRange(usage?.days ?? [], range, now)), [usage, range, now]);
  const calls = rows.reduce((s, r) => s + r.calls, 0);
  return (
    <Panel id="dt-tools" title={`Tools agents use, ${RANGE_LABEL[range].toLowerCase()}`} scanning={Boolean(usage?.scanning) && rows.length > 0}
      meta={rows.length ? `Top ${rows.length}, ${calls.toLocaleString()} calls` : undefined}>
      {rows.length ? <ToolTable rows={rows} /> : <Waiting usage={usage} empty="No tool calls in this range" />}
      <p className="hm-context dg-basis">The last column is the share of calls that returned an error. Codex logs do not mark failed calls, so Codex tools show none.</p>
    </Panel>
  );
}

export function CacheWidget({ usage, now, range }: { usage: UsageResponse | null; now: number; range: UsageRange }) {
  const t = useMemo(() => {
    const days = inRange(usage?.days ?? [], range, now);
    const byDay = new Map(days.map(d => [d.day, d]));
    // One bar per calendar day in the range, zero on days without cache reads.
    const series = dailySeries(days, range, now, 'cost').map(x => Object.values(byDay.get(x.day)?.cache ?? {}).reduce((s, c) => s + c.saved, 0));
    return { ...cacheTotals(days), series };
  }, [usage, range, now]);
  return (
    <Panel id="dt-cache" title={`Prompt cache savings, ${RANGE_LABEL[range].toLowerCase()}`} scanning={Boolean(usage?.scanning) && t.reads > 0}>
      {t.reads > 0 ? <CacheSavings {...t} /> : <Waiting usage={usage} empty="No cache reads in this range" />}
      <p className="hm-context dg-basis">Each cache read costs far less than the same tokens as plain input. Claude models only, at list prices. Cache writes cost more than plain input and are not subtracted here. Token counts include Codex cached input.</p>
    </Panel>
  );
}

/** Downloads daily usage per model as a CSV file. */
export function ExportCsv({ usage }: { usage: UsageResponse | null }) {
  return (
    <button type="button" className="dg-link" disabled={!usage?.days.length} title="Download tokens and estimated cost per day and model" onClick={() => {
      if (!usage) return;
      const url = URL.createObjectURL(new Blob([usageCsv(usage.days)], { type: 'text/csv' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `canopy-usage-${new Date().toISOString().slice(0, 10)}.csv` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }}>Export CSV</button>
  );
}
