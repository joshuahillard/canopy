import { PanelRightClose } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Session } from './shared';
import { Flow, elapsed, tokenCount } from './Flow';
import { tokensLabel } from './canopy/live';
import { costOf } from './prices';
import { IconButton } from './ui';
import { useLiveSessions, useSession } from './useSession';

export function FlowPanel({ session, onClose }: { session: Session; onClose: () => void }) {
  const [now, setNow] = useState(Date.now);
  const { sessions } = useLiveSessions();
  const managed = sessions.find(s => s.claudeSessionId === session.session_id && s.host === session.host);
  const live = useSession(managed?.id ?? null);
  const results = live.items.filter(item => item.kind === 'result');
  const measuredCosts = results.filter(item => item.costUsd !== undefined);
  const actualCost = measuredCosts.length ? measuredCosts.reduce((sum, item) => sum + item.costUsd!, 0) : session.costUsd;
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const workers = Object.values(session.subagents);
  const active = workers.filter(w => w.status === 'working').length;
  const tokens = [session, ...workers].reduce((n, worker) => n + tokenCount(worker), 0);
  const cost = (actualCost ?? costOf(session.model, session.tokens, session.tokensByModel)) + workers.reduce((n, worker) => n + costOf(worker.model, worker.tokens, worker.tokensByModel), 0);
  const estimate = actualCost === undefined || workers.length > 0;
  const stoppable = managed && managed.status !== 'ended' && managed.status !== 'error' ? managed.id : null;
  const crew = workers.length === 0 ? 'No workers yet' : `${workers.length} ${workers.length === 1 ? 'worker' : 'workers'}${active ? `, ${active} working` : ''}`;
  return <section aria-label="Canopy" className="flex h-full min-h-0 flex-col">
    <div className="flex shrink-0 items-start gap-2 border-b border-border py-1.5 pl-3 pr-1">
      <div className="flex min-w-0 flex-1 flex-col" aria-label="Chat totals"
        title={`Tokens are input plus output across the chat and its workers. ${estimate ? 'Cost is estimated by model and cache duration.' : 'Cost comes from the session engine.'}`}>
        <span className="text-[13px] font-medium leading-[18px] text-text">Canopy</span>
        <span className="truncate text-[12px] leading-4 tabular-nums text-text-3">{crew} · {elapsed(session, now)} running</span>
        <span className="truncate text-[12px] leading-4 tabular-nums text-text-3">{tokensLabel(tokens)} · {estimate ? 'about ' : ''}${cost.toFixed(2)}</span>
      </div>
      <IconButton icon={PanelRightClose} label="Collapse Canopy" onClick={onClose} />
    </div>
    <div className="min-h-0 flex-1"><Flow session={session} liveId={stoppable} /></div>
  </section>;
}
