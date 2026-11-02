import { PanelRightClose } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Session } from './shared';
import { Flow } from './Flow';
import { shortAge, tokensLabel } from './canopy/live';
import { IconButton } from './ui';
import { useLiveSessions, useSessionTranscript } from './useSession';
import { ESTIMATED_COST_BASIS, isWorking, chatTotals, sessionDuration } from './numbers';
import { usePageVisible } from './LeafDrift';

export function FlowPanel({ session, onClose }: { session: Session; onClose: () => void }) {
  const [now, setNow] = useState(Date.now);
  const { sessions } = useLiveSessions();
  const managed = sessions.find(s => s.claudeSessionId === session.session_id && s.host === session.host);
  const transcript = useSessionTranscript(managed?.id ?? null);
  const visible = usePageVisible();
  useEffect(() => {
    if (!visible) return;
    setNow(Date.now());
    const timer = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    return () => clearInterval(timer);
  }, [visible]);
  const workers = Object.values(session.subagents);
  const active = workers.filter(w => isWorking(w, now)).length;
  const { tokens, cost, estimated } = chatTotals(session, transcript.items.filter(item => item.kind === 'result'));
  const done = session.status === 'idle' || session.status === 'ended';
  const stoppable = managed && managed.status !== 'ended' && managed.status !== 'error' ? managed.id : null;
  const crew = workers.length === 0 ? (done ? 'Done' : 'No workers yet') : `${workers.length} ${workers.length === 1 ? 'worker' : 'workers'}${active ? `, ${active} working` : ''}`;
  return <section aria-label="Canopy" className="flex h-full min-h-0 flex-col">
    <div className="flex shrink-0 items-start gap-2 border-b border-border py-1.5 pl-3 pr-1">
      <div className="flex min-w-0 flex-1 flex-col" aria-label="Chat totals"
        title={`Tokens are input plus output across the chat and its workers. ${ESTIMATED_COST_BASIS}.`}>
        <span className="text-[13px] font-medium leading-[18px] text-text">Canopy</span>
        <span className="truncate text-[12px] leading-4 tabular-nums text-text-3">{crew} · {shortAge(sessionDuration(session, now))}{done ? '' : ' elapsed'}</span>
        <span className="truncate text-[12px] leading-4 tabular-nums text-text-3">{tokens === undefined ? 'Tokens unavailable' : tokensLabel(tokens)} · {cost === null ? 'Cost unavailable' : `${estimated ? 'Estimated cost' : 'Cost'} $${cost.toFixed(2)}`}</span>
      </div>
      <IconButton icon={PanelRightClose} label="Collapse Canopy" onClick={onClose} />
    </div>
    <div className="min-h-0 flex-1"><Flow session={session} liveId={stoppable} /></div>
  </section>;
}
