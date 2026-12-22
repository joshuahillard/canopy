import { GitBranch } from 'lucide-react';
import { modelLabel } from './board/Card';
import { hhmm } from './Charts';
import type { HandoffSide } from './api';

const label = (side: HandoffSide) => modelLabel(side.model) ?? 'Claude';

/** One thin divider where a chat changed models; the brief the new model received sits behind a disclosure. */
export function HandoffRow({ row }: { row: { ts: string; from: HandoffSide; to: HandoffSide; brief?: string } }) {
  return <div className="aw-handoff" role="separator" aria-label={`Handed off to ${label(row.to)}`}>
    <div className="aw-handoff-line">
      <GitBranch aria-hidden size={14} />
      <span>Handed off to {label(row.to)} · from {label(row.from)} · {hhmm(Date.parse(row.ts))}</span>
    </div>
    {row.brief && <details className="aw-handoff-brief">
      <summary>Show what was sent</summary>
      <pre>{row.brief}</pre>
    </details>}
  </div>;
}
