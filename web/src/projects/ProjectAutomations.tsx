import { useEffect, useState } from 'react';
import { MessageSquare, Pause, Play, Plus, Workflow } from 'lucide-react';
import { liveKey } from '../api';
import { IconButton } from '../ui';
import { setEnabled } from '../automations/api';
import { openAutomation } from '../automationsRoute';
import { openSeasons } from '../canopies/Habits';
import { PAUSED, runChatShown, statusWord, triggerLabel, type Automation, type StatusTone } from '../automations/model';

const TONE: Record<StatusTone, string> = { ok: 'var(--done)', quiet: 'var(--idle)', none: 'var(--idle)', warn: 'var(--waiting)', bad: 'var(--stale)', live: 'var(--working)' };
const ACTIVE = new Set(['pending', 'running', 'waiting']);

/** The run state a row shows: paused, or how the last run went. Failed and Needs you get a colored dot. */
function state(a: Automation): [string, string] {
  if (!a.enabled) return [PAUSED, TONE.none];
  const s = statusWord(a.lastRun);
  return [s.word, TONE[s.tone]];
}

/** A project's automations in the sidebar tree: name, schedule and run state, and the last run's chat. A row opens the season on the Seasons page, which owns editing and running. */
export function ProjectAutomations({ automations, folder, onOpenChat }: { automations: Automation[]; folder: string; onOpenChat: (key: string) => void }) {
  const [paused, setPaused] = useState<Record<string, boolean>>({});
  // The 30 s list refresh is the truth; local flips only bridge the gap until it lands.
  const sig = automations.map((a) => `${a.id}|${a.enabled}|${a.lastRun?.id ?? ''}|${a.lastRun?.status ?? ''}`).join(',');
  useEffect(() => { setPaused({}); }, [sig]);
  return (
    <>
      {automations.map((a0) => {
        const a: Automation = { ...a0, enabled: paused[a0.id] === undefined ? a0.enabled : !paused[a0.id] };
        const [label, color] = state(a);
        const when = a.triggers[0] ? triggerLabel(a.triggers[0]) : 'No trigger';
        const last = a.lastRun;
        const finished = !!last && !ACTIVE.has(last.status);
        return (
          <div key={a.id} className="group relative">
            <button type="button" className="aw-chat-btn aw-auto-row" onClick={() => openSeasons(a.owner ?? a.canopy, a.id)}>
              <Workflow size={14} aria-hidden className="aw-auto-icon" />
              <span className="aw-auto-lines">
                <span className={`aw-chat-title${a.enabled ? '' : ' text-text-2'}`}>{a.name}</span>
                <span className="aw-auto-sub"><span className="cn-dot" style={{ background: color }} aria-hidden />{when} · {label}</span>
              </span>
            </button>
            <div className="aw-chat-actions absolute right-1 top-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
              <IconButton icon={a.enabled ? Pause : Play} label={a.enabled ? 'Pause' : 'Enable'}
                onClick={() => void setEnabled(a.id, !a.enabled).then((r) => r.ok && setPaused((s) => ({ ...s, [a.id]: a.enabled })))} />
            </div>
            {last && (runChatShown(last)
              ? <button type="button" className="aw-chat-btn aw-auto-chat" onClick={() => onOpenChat(liveKey(last.sessionId!))}><MessageSquare size={12} aria-hidden />Last run chat</button>
              : finished && last.sessionId && <span className="aw-auto-chat text-text-2"><MessageSquare size={12} aria-hidden />Chat removed</span>)}
          </div>
        );
      })}
      <button type="button" className="aw-chat-btn text-text-2" onClick={() => void openAutomation({ cwd: folder })}>
        <Plus size={14} aria-hidden className="aw-auto-icon" />
        <span className="aw-chat-title">New season</span>
      </button>
    </>
  );
}
