import { useMemo, useState } from 'react';
import { fmtCost } from '../components/homeParts';
import { filterFacts, isSubscription, type Facts } from './facts';
import { useRangeLabel } from './rangeSlot';

import { Donut, nameColor } from '../Charts';
import { RowsSkeleton } from './Skeletons';
import { costGroups, type UsageRange } from './usageMath';
import { Panel, Seg } from './UsageWidgets';

/** Estimated cost as a donut, by content project or by folder. Plan-only groups read "subscription". */
export function CostByProjectWidget({ facts, now, range }: { facts: Facts | null; now: number; range: UsageRange }) {
  const [by, setBy] = useState<'project' | 'folder'>('project');
  const rangeLabel = useRangeLabel(range);
  const groups = useMemo(() => {
    if (!facts) return null;
    return costGroups(filterFacts(facts, null, range, now).rows, by, isSubscription).filter((g) => g.subscription || g.cost >= 0.005).slice(0, 12);
  }, [facts, range, now, by]);
  const anyPlan = (groups ?? []).some((g) => g.subscription);
  return (
    <Panel id="dg-costproj" title={`Cost by ${by}, ${rangeLabel}`} info="Estimated at list prices. Codex and GPT models run on a subscription plan, so a group with only those shows subscription instead of $0."
      meta={<Seg label="Group by" value={by} onChange={setBy} options={[['project', 'Project'], ['folder', 'Folder']]} />}>
      {!groups ? <RowsSkeleton rows={6} /> : groups.length === 0 ? <p className="hm-empty dg-pending">No cost in this range</p> : (
        <>
          <Donut rows={groups.map((g) => ({ key: g.key, label: g.subscription ? `${g.label} (subscription)` : g.label, value: g.cost, color: nameColor(g.key) }))} format={fmtCost} totalLabel={`by ${by}`} max={8} />
          {anyPlan && <p className="dcb-note">Subscription: Codex and GPT usage is covered by a plan and has no per-token cost here.</p>}
        </>
      )}
    </Panel>
  );
}
