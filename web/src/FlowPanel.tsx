import { useEffect, useState } from 'react';
import type { Session } from './shared';
import { Flow, elapsed, formatTokens, tokenCount } from './Flow';
import { costOf } from './prices';
import { useLiveSessions, useSession } from './useSession';

export function FlowPanel({ session }: { session: Session }) {
  const [now, setNow] = useState(Date.now);
  const { sessions } = useLiveSessions();
  const managed = sessions.find(s => s.claudeSessionId === session.session_id && s.host === session.host);
  const live = useSession(managed?.id ?? null);
  const results = live.items.filter(item => item.kind === 'result');
  const measuredCosts = results.filter(item => item.costUsd !== undefined);
  const actualCost = measuredCosts.length ? measuredCosts.reduce((sum, item) => sum + item.costUsd!, 0) : session.costUsd;
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const workers = Object.values(session.subagents);
  const tokens = [session, ...workers].reduce((n, worker) => n + tokenCount(worker), 0);
  const cost = (actualCost ?? costOf(session.model, session.tokens, session.tokensByModel)) + workers.reduce((n, worker) => n + costOf(worker.model, worker.tokens, worker.tokensByModel), 0);
  return <section aria-label="Canopy" className="flex h-full min-h-0 flex-col">
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[12px] font-normal text-text-2 tabular-nums" aria-label="Chat totals">
      <span>1 session · {workers.length} {workers.length === 1 ? 'worker' : 'workers'}</span>
      <span title="Input plus output tokens">{formatTokens(tokens)} tokens</span>
      <span title="Estimated API cost by model and cache duration. Legacy writes use the 5-minute rate; Haiku uses the short-prompt rate. Session-engine cost is used when available.">{actualCost === undefined || workers.length > 0 ? '~' : ''}${cost.toFixed(2)}</span>
      <span>{elapsed(session, now)}</span>
    </div>
    <div className="min-h-0 flex-1"><Flow session={session} /></div>
  </section>;
}
