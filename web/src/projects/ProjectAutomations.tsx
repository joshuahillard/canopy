import { useEffect, useState } from 'react';
import { MessageSquare, Pause, Play, Plus, Workflow, Zap } from 'lucide-react';
import { liveKey } from '../api';
import { Button, IconButton } from '../ui';
import { runNow, setEnabled } from '../automations/api';
import { openAutomation } from '../automationsRoute';
import { runChatShown, triggerLabel, type Automation } from '../automations/model';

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

/** A project's automations in the sidebar tree: name, schedule and run state, hover actions, and the last run's chat. */
export function ProjectAutomations({ automations, folder, onOpenChat }: { automations: Automation[]; folder: string; onOpenChat: (key: string) => void }) {
  const [paused, setPaused] = useState<Record<string, boolean>>({});
  const [started, setStarted] = useState<Record<string, boolean>>({});
  const [confirm, setConfirm] = useState<string | null>(null);
  // The 30 s list refresh is the truth; local flips only bridge the gap until it lands.
  const sig = automations.map((a) => `${a.id}|${a.enabled}|${a.lastRun?.id ?? ''}|${a.lastRun?.status ?? ''}`).join(',');
  useEffect(() => { setPaused({}); setStarted({}); }, [sig]);
  return (
    <>
      {automations.map((a0) => {
        const a: Automation = { ...a0, enabled: paused[a0.id] === undefined ? a0.enabled : !paused[a0.id], lastRun: started[a0.id] ? ({ ...(a0.lastRun as object), status: 'running' } as Automation['lastRun']) : a0.lastRun };
        const [label, color] = state(a);
        const when = a.triggers[0] ? triggerLabel(a.triggers[0]) : 'No trigger';
        const last = a.lastRun;
        return (
          <div key={a.id} className="group relative">
            <button type="button" className="aw-chat-btn aw-auto-row" onClick={() => void openAutomation({ id: a.id })}>
              <Workflow size={14} aria-hidden className="aw-auto-icon" />
              <span className="aw-auto-lines">
                <span className={`aw-chat-title${a.enabled ? '' : ' text-text-2'}`}>{a.name}</span>
                <span className="aw-auto-sub"><span className="cn-dot" style={{ background: color }} aria-hidden />{when} · {label}</span>
              </span>
            </button>
            <div className={`aw-chat-actions absolute right-1 top-2 flex items-center gap-1 ${confirm === a.id ? '' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'}`}>
              {confirm === a.id ? (
                <Button variant="ghost" autoFocus onBlur={() => setConfirm(null)} onKeyDown={(e) => e.key === 'Escape' && setConfirm(null)}
                  onClick={() => { setConfirm(null); void runNow(a.id).then((r) => r.ok && setStarted((s) => ({ ...s, [a.id]: true }))); }}>Confirm run</Button>
              ) : (
                <>
                  <IconButton icon={Zap} label="Run now" onClick={() => setConfirm(a.id)} />
                  <IconButton icon={a.enabled ? Pause : Play} label={a.enabled ? 'Pause' : 'Enable'}
                    onClick={() => void setEnabled(a.id, !a.enabled).then((r) => r.ok && setPaused((s) => ({ ...s, [a.id]: a.enabled })))} />
                </>
              )}
            </div>
            {last && (runChatShown(last)
              ? <button type="button" className="aw-chat-btn aw-auto-chat" onClick={() => onOpenChat(liveKey(last.sessionId!))}><MessageSquare size={12} aria-hidden />Last run chat</button>
              : last.sessionId && <span className="aw-auto-chat text-text-2"><MessageSquare size={12} aria-hidden />Chat removed</span>)}
          </div>
        );
      })}
      <button type="button" className="aw-chat-btn text-text-2" onClick={() => void openAutomation({ cwd: folder })}>
        <Plus size={14} aria-hidden className="aw-auto-icon" />
        <span className="aw-chat-title">New automation</span>
      </button>
    </>
  );
}
