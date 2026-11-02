import { PanelRightClose } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Session } from './shared';
import { CanopyTree } from './canopy/CanopyTree';
import { buildTree } from './canopy/treeModel';
import { countTokens, shortAge, tokensLabel } from './canopy/live';
import { USAGE_MISSING, USAGE_MISSING_WHY, problemCounts, problemSummary } from './canopy/lanes';
import { IconButton } from './ui';
import { useLiveSessions, useSavedSessionHistory, useSessionTranscript, useTitles } from './useSession';
import { cleanTitle } from './sessions';
import { completeTrail } from './trailText';
import { ESTIMATED_COST_BASIS, chatTotals, sessionDuration } from './numbers';
import { usePageVisible } from './LeafDrift';

/** Where this chat's own worker data stands: not here yet, or its load failed. Absent once it has arrived. */
export type WorkersLoad = 'loading' | 'failed';

export const WORKERS_FAILED = "Could not load this chat's workers";

/** Placeholder while the chat's workers load, so an empty tree never stands in for data that has not arrived. */
export function WorkersLoading() {
  return <div role="status" aria-busy="true" className="flex flex-col gap-3 p-4">
    <span className="text-[13px] text-text-2">Loading workers</span>
    <div aria-hidden="true" className="flex flex-col gap-2 motion-safe:animate-pulse">
      {['w-2/3', 'w-1/2', 'w-3/5'].map(w => <div key={w} className={`h-3 ${w} rounded-[4px] bg-raised`} />)}
    </div>
  </div>;
}

/** Agents working in a chat, counted from the tree exactly as its Follow line reads them as running. */
export function workingAgents(session: Session | null, now = Date.now()): number {
  if (!session) return 0;
  const { trunk, branches } = buildTree(session, { now });
  const chatActive = trunk.status !== 'done';
  return (trunk.status === 'running' || trunk.status === 'waiting' ? 1 : 0)
    + branches.filter(b => b.status === 'running' || b.status === 'waiting' || (chatActive && b.status === 'quiet')).length;
}

export function FlowPanel({ session, load, onClose }: { session: Session; load?: WorkersLoad; onClose: () => void }) {
  const [now, setNow] = useState(Date.now);
  const { sessions } = useLiveSessions();
  const managed = sessions.find(s => session.key === `live:${s.id}` || (s.claudeSessionId === session.session_id && s.host === session.host));
  const transcript = useSessionTranscript(managed?.id ?? null);
  const history = useSavedSessionHistory(session.key);
  const flowSession = useMemo(() => ({ ...session, model: managed?.model ?? session.model,
    trail: history && !history.loading ? completeTrail(session.trail, history.events, history.texts) : session.trail,
  }), [session, managed?.model, history]);
  const visible = usePageVisible();
  const loading = load === 'loading';
  useEffect(() => {
    if (!visible) return;
    setNow(Date.now());
    const timer = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    return () => clearInterval(timer);
  }, [visible]);
  const workers = Object.values(session.subagents);
  const active = workingAgents(session, now);
  const title = useTitles()[session.key] ?? managed?.title ?? cleanTitle(session.ask || session.project || 'Chat');
  const { tokens, cost, estimated } = chatTotals(session, transcript.items.filter(item => item.kind === 'result'));
  const notShown = Math.max(0, (tokens ?? 0) - countTokens(session) - workers.reduce((sum, worker) => sum + countTokens(worker), 0));
  const stoppable = managed && managed.status !== 'ended' && managed.status !== 'error' ? managed.id : null;
  const counts = loading || load === 'failed' ? null : problemCounts(buildTree(session, { now }));
  const problems = counts && problemSummary(counts) ? counts : null;
  const crew = loading ?'Loading workers' : load === 'failed' ? WORKERS_FAILED : `${workers.length === 0 ? 'No workers in this chat' : `${workers.length} ${workers.length === 1 ? 'worker' : 'workers'}`}${active ? `, ${active} ${active === 1 ? 'agent' : 'agents'} working` : ''}`;
  return <section aria-label="Canopy" aria-busy={loading || undefined} className="flex h-full min-h-0 flex-col">
    <div className="flex shrink-0 items-start gap-2 border-b border-border py-1.5 pl-3 pr-1">
      <div className="flex min-w-0 flex-1 flex-col" aria-label="Chat totals"
        title={`Tokens are input plus output across the chat and its workers. ${ESTIMATED_COST_BASIS}.`}>
        <span className="text-[13px] font-medium leading-[18px] text-text">Canopy</span>
        <span className="aw-sheet-title truncate text-[13px] leading-[18px] text-text-2" title={title}>{title}</span>
        <span className="text-[12px] leading-4 tabular-nums text-text-3">{crew} · ran {shortAge(sessionDuration(session, now))}</span>
        {problems && <span className="text-[12px] font-medium leading-4 tabular-nums text-text-2">Needs a look:{' '}
          {[problems.failed && <span key="f" className="text-[var(--stale)]">{problems.failed} failed</span>,
            problems.quiet && <span key="q" className="text-[var(--waiting)]">{problems.quiet} quiet</span>,
            problems.waiting && <span key="w" className="text-[var(--waiting)]">{problems.waiting} waiting on you</span>]
            .filter(Boolean).flatMap((part, i) => (i ? [' · ', part] : [part]))}
        </span>}
        <span className="truncate text-[12px] leading-4 tabular-nums text-text-3" title={tokens === undefined ? USAGE_MISSING_WHY : undefined}>
          {[tokens === undefined ? USAGE_MISSING : tokensLabel(tokens), cost !== null && `${estimated ? 'Estimated cost' : 'Cost'} $${cost.toFixed(2)}`].filter(Boolean).join(' · ')}
        </span>
        {notShown > 0 && <span className="text-[12px] leading-4 text-text-3">Main session includes {tokensLabel(notShown)} not shown on nodes.</span>}
      </div>
      <IconButton icon={PanelRightClose} label="Collapse Canopy" onClick={onClose} />
    </div>
    <div className="min-h-0 flex-1">{loading ? <WorkersLoading /> : load === 'failed' ? <p role="alert" className="p-4 text-[13px] text-text-2">{WORKERS_FAILED}.</p> : <CanopyTree session={flowSession} liveId={stoppable} />}</div>
  </section>;
}
