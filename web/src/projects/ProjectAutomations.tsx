import { Plus, Workflow } from 'lucide-react';
import { openAutomation } from '../automationsRoute';
import { triggerLabel, type Automation } from '../automations/model';

/** The run state a row shows: paused, running, or how the last run ended. */
function state(a: Automation): [string, string] {
  if (!a.enabled) return ['Paused', 'var(--idle)'];
  const s = a.lastRun?.status;
  if (s === 'pending' || s === 'running') return ['Running', 'var(--working)'];
  if (s === 'waiting') return ['Needs input', 'var(--waiting)'];
  if (s === 'failed') return ['Last run failed', 'var(--stale)'];
  if (s === 'done') return ['Last ran fine', 'var(--done)'];
  return ['Not run yet', 'var(--idle)'];
}

/** A project's automations in the sidebar tree: name, then schedule and run state. */
export function ProjectAutomations({ automations, folder }: { automations: Automation[]; folder: string }) {
  return (
    <>
      {automations.map((a) => {
        const [label, color] = state(a);
        const when = a.triggers[0] ? triggerLabel(a.triggers[0]) : 'No trigger';
        return (
          <button key={a.id} type="button" className="aw-chat-btn aw-auto-row" onClick={() => void openAutomation({ id: a.id })}>
            <Workflow size={14} aria-hidden className="aw-auto-icon" />
            <span className="aw-auto-lines">
              <span className={`aw-chat-title${a.enabled ? '' : ' text-text-2'}`}>{a.name}</span>
              <span className="aw-auto-sub"><span className="cn-dot" style={{ background: color }} aria-hidden />{when} · {label}</span>
            </span>
          </button>
        );
      })}
      <button type="button" className="aw-chat-btn text-text-2" onClick={() => void openAutomation({ cwd: folder })}>
        <Plus size={14} aria-hidden className="aw-auto-icon" />
        <span className="aw-chat-title">New automation</span>
      </button>
    </>
  );
}
