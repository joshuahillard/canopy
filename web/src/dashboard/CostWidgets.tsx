import { useMemo, useState } from 'react';
import { fmtCost } from '../components/homeParts';
import { filterFacts, isSubscription, type Facts } from './facts';
import { useRangeLabel } from './rangeSlot';
import { RowsSkeleton } from './Skeletons';
import { costGroups, type UsageRange } from './usageMath';
import { Panel, Seg } from './UsageWidgets';

/** Estimated cost as horizontal bars, by content project or by folder. Plan-only groups read "subscription". */
export function CostByProjectWidget({ facts, now, range }: { facts: Facts | null; now: number; range: UsageRange }) {
  const [by, setBy] = useState<'project' | 'folder'>('project');
  const rangeLabel = useRangeLabel(range);
  const groups = useMemo(() => {
    if (!facts) return null;
    return costGroups(filterFacts(facts, null, range, now).rows, by, isSubscription).filter((g) => g.subscription || g.cost >= 0.005).slice(0, 12);
  }, [facts, range, now, by]);
  const max = Math.max(...(groups ?? []).map((g) => g.cost), 0);
  const anyPlan = (groups ?? []).some((g) => g.subscription);
  return (
    <Panel id="dg-costproj" title={`Cost by ${by}, ${rangeLabel}`} info="Estimated at list prices. Codex and GPT models run on a subscription plan, so a group with only those shows subscription instead of $0."
      meta={<Seg label="Group by" value={by} onChange={setBy} options={[['project', 'Project'], ['folder', 'Folder']]} />}>
      {!groups ? <RowsSkeleton rows={6} /> : groups.length === 0 ? <p className="hm-empty dg-pending">No cost in this range</p> : (
        <>
          <ol className="dcb" aria-label={`Estimated cost by ${by}`}>
            {groups.map((g) => {
              const text = g.subscription ? 'subscription' : fmtCost(g.cost);
              return (
                <li key={g.key} tabIndex={0} title={`${g.label}: ${text}`} aria-label={`${g.label}: ${text}`}>
                  <span className="dcb-name">{g.label}</span>
                  <span className="dcb-bar" aria-hidden><i style={{ width: `${max > 0 ? Math.max(g.cost > 0 ? 2 : 0, (g.cost / max) * 100) : 0}%` }} /></span>
                  <span className="dcb-n">{text}</span>
                </li>
              );
            })}
          </ol>
          {anyPlan && <p className="dcb-note">Subscription: Codex and GPT usage is covered by a plan and has no per-token cost here.</p>}
        </>
      )}
    </Panel>
  );
}
