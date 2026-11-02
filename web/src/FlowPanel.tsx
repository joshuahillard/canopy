import { PanelRightClose } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Session } from './shared';
import { Flow, elapsed, tokenCount } from './Flow';
import { tokensLabel } from './canopy/live';
import { IconButton } from './ui';
import { useLiveSessions } from './useSession';
import { ESTIMATED_COST_BASIS, isWorking, sessionCost } from './numbers';

export function FlowPanel({ session, onClose }: { session: Session; onClose: () => void }) {
  const [now, setNow] = useState(Date.now);
  const { sessions } = useLiveSessions();
  const managed = sessions.find(s => s.claudeSessionId === session.session_id && s.host === session.host);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const workers = Object.values(session.subagents);
  const active = workers.filter(w => isWorking(w, now)).length;
  const tokens = [session, ...workers].reduce((n, worker) => n + tokenCount(worker), 0);
  // Same estimate as Home and the chat header, so the numbers agree everywhere.
  const cost = sessionCost(session);
  const stoppable = managed && managed.status !== 'ended' && managed.status !== 'error' ? managed.id : null;
  const crew = workers.length === 0 ? 'No workers yet' : `${workers.length} ${workers.length === 1 ? 'worker' : 'workers'}${active ? `, ${active} working` : ''}`;
  return <section aria-label="Canopy" className="flex h-full min-h-0 flex-col">
    <div className="flex shrink-0 items-start gap-2 border-b border-border py-1.5 pl-3 pr-1">
      <div className="flex min-w-0 flex-1 flex-col" aria-label="Chat totals"
        title={`Tokens are input plus output across the chat and its workers. ${ESTIMATED_COST_BASIS}.`}>
        <span className="text-[13px] font-medium leading-[18px] text-text">Canopy</span>
        <span className="truncate text-[12px] leading-4 tabular-nums text-text-3">{crew} · {elapsed(session, now)} running</span>
        <span className="truncate text-[12px] leading-4 tabular-nums text-text-3">{tokensLabel(tokens)} · Estimated cost ${cost.toFixed(2)}</span>
      </div>
      <IconButton icon={PanelRightClose} label="Collapse Canopy" onClick={onClose} />
    </div>
    <div className="min-h-0 flex-1"><Flow session={session} liveId={stoppable} /></div>
  </section>;
}
