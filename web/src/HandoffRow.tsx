import { GitBranch } from 'lucide-react';
import { modelLabel } from './sidebarRows';
import type { HandoffSide } from './api';

const label = (side: HandoffSide) => modelLabel(side.model);
const time = (ts: string) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** One thin divider where a chat changed models; the brief the new model received sits behind a disclosure. */
export function HandoffRow({ row }: { row: { ts: string; from: HandoffSide; to: HandoffSide; brief?: string } }) {
  return <div className="aw-handoff" role="group" aria-label="Model handoff">
    <div className="aw-handoff-line">
      <GitBranch aria-hidden size={15} />
      <span>Handed off to {label(row.to)} · from {label(row.from)} · {time(row.ts)}</span>
    </div>
    {row.brief && <details className="aw-handoff-brief">
      <summary>Show what was sent</summary>
      <pre>{row.brief}</pre>
    </details>}
  </div>;
}
