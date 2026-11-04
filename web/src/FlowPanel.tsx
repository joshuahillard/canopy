import { ArrowLeft, PanelRightClose } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Session } from './shared';
import { CanopyTree } from './canopy/CanopyTree';
import { Flow } from './Flow';
import { RecapView, SHOW_RECAP, recapRequest } from './canopy/ChatRecap';
import { buildTree } from './canopy/treeModel';
import { shortAge, tokensLabel } from './canopy/live';
import { IconButton } from './ui';
import { useLiveSessions, useSavedSessionHistory, useSessionTranscript } from './useSession';
import { completeTrail } from './trailText';
import { ESTIMATED_COST_BASIS, chatTotals, sessionDuration } from './numbers';
import { usePageVisible } from './LeafDrift';
import { useSettings } from './Settings';
import { formatKeys, resolveBindings } from './shortcuts';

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
  const { trunk } = buildTree(session, { now });
  return (trunk.status === 'running' || trunk.status === 'waiting' ? 1 : 0) + workingWorkers(session, now);
}

/** Subagents working in a chat, the chat itself left out. */
export function workingWorkers(session: Session | null, now = Date.now()): number {
  return workingWorkerIds(session, now).length;
}

/** Ids of the subagents working in a chat. */
export function workingWorkerIds(session: Session | null, now = Date.now()): string[] {
  if (!session) return [];
  const { trunk, branches } = buildTree(session, { now });
  const chatActive = trunk.status !== 'done';
  return branches.filter(b => b.status === 'running' || b.status === 'waiting' || (chatActive && b.status === 'quiet')).map(b => b.id);
}

/** `follow` swaps the agent list for the flow chart while Follow workers gives the panel the screen. */
export function FlowPanel({ session, load, follow, onClose }: { session: Session; load?: WorkersLoad; follow?: boolean; onClose: () => void }) {
  const [now, setNow] = useState(Date.now);
  const [settings] = useSettings();
  const keyLabel = formatKeys(resolveBindings(settings.bindings)['app.toggleCanopy']);
  const { sessions } = useLiveSessions();
  const managed = sessions.find(s => session.key === `live:${s.id}` || (s.claudeSessionId === session.session_id && s.host === session.host));
  const transcript = useSessionTranscript(managed?.id ?? null);
  const history = useSavedSessionHistory(session.key);
  const flowSession = useMemo(() => ({ ...session, model: managed?.model ?? session.model,
    trail: history && !history.loading ? completeTrail(session.trail, history.events, history.texts) : session.trail,
  }), [session, managed?.model, history]);
  const [recap, setRecap] = useState(() => recapRequest.key === session.key);
  useEffect(() => {
    if (recapRequest.key === session.key) recapRequest.key = null;
    const show = (e: Event) => { if ((e as CustomEvent<{ sessionKey?: string }>).detail?.sessionKey === session.key) { recapRequest.key = null; setRecap(true); } };
    window.addEventListener(SHOW_RECAP, show);
    return () => window.removeEventListener(SHOW_RECAP, show);
  }, [session.key]);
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
  const { tokens, cost, estimated } = chatTotals(session, transcript.items.filter(item => item.kind === 'result'));
  const stoppable = managed && managed.status !== 'ended' && managed.status !== 'error' ? managed.id : null;
  const crew = loading ?'Loading workers' : load === 'failed' ? WORKERS_FAILED : `${workers.length === 0 ? 'No workers in this chat' : `${workers.length} ${workers.length === 1 ? 'worker' : 'workers'}`}${active ? `, ${active} ${active === 1 ? 'agent' : 'agents'} working` : ''}`;
  return <section aria-label="Canopy" aria-busy={loading || undefined} className="flex h-full min-h-0 flex-col">
    <div className="flex shrink-0 items-start gap-2 border-b border-border py-2.5 pl-4 pr-1">
      <div className="flex min-w-0 flex-1 flex-col" aria-label="Chat totals"
        title={`Tokens are input plus output across the chat and its workers. ${ESTIMATED_COST_BASIS}.`}>
        <span className="text-[15px] font-medium leading-6 text-text">Agents</span>
        <span className="text-[13px] leading-5 tabular-nums text-text-2">
          {[`${crew} · ran ${shortAge(sessionDuration(session, now))}`, tokens !== undefined && tokensLabel(tokens), cost !== null && `$${cost.toFixed(2)}`].filter(Boolean).join(' · ')}
        </span>
      </div>
      {follow
        ? <button type="button" onClick={onClose} title={`Back to chat (${keyLabel})`}
            className="mt-0.5 mr-2 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] px-2.5 text-[13px] text-text-2 hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]">
            <ArrowLeft size={15} aria-hidden="true" />Back to chat
          </button>
        : <IconButton icon={PanelRightClose} label="Collapse Canopy" onClick={onClose} />}
    </div>
    <div className="min-h-0 min-w-0 flex-1 [overflow:clip] [contain:paint]">{recap ? <RecapView session={flowSession} onBack={() => setRecap(false)} /> : loading ? <WorkersLoading /> : load === 'failed' ? <p role="alert" className="p-4 text-[13px] text-text-2">{WORKERS_FAILED}.</p> : follow ? <Flow session={flowSession} liveId={stoppable} landscape /> : <CanopyTree session={flowSession} liveId={stoppable} />}</div>
  </section>;
}
