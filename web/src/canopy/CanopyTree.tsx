import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '../shared';
import { usePageVisible } from '../LeafDrift';
import { buildTree, followSentence, type BranchStatus } from './treeModel.ts';
import { AgentList } from './AgentList';
import { useFullTrails } from './useFullTrails.ts';
import { useDuckColor } from '../mascot/Duck';
import { readSettings } from '../Settings';

const STATUS_DOT: Record<BranchStatus, string> = { running: 'var(--working)', quiet: 'var(--waiting)', waiting: 'var(--waiting)', done: 'var(--text-3)', failed: 'var(--stale)' };


export function CanopyTree({ session: sent }: { session: Session; liveId: string | null }) {
  const session = useFullTrails(sent) ?? sent;
  const [now, setNow] = useState(Date.now);
  const visible = usePageVisible();

  useEffect(() => {
    if (!visible) return;
    setNow(Date.now());
    const timer = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    return () => clearInterval(timer);
  }, [visible]);

  const duck = useDuckColor(session.cwd ?? undefined, session.host);
  const carl = readSettings().mascot !== false ? duck : null;
  const tree = useMemo(() => buildTree(session, { now }), [session, now]);
  const sentence = followSentence(tree, now);
  // Screen readers hear a change of worker, status or step, not every tick of the age.
  const announce = sentence.replace(/, (\d+h )?\d+[smh] in\./, '.');
  const live = tree.branches.find(b => b.status === 'running' || b.status === 'waiting') ?? tree.trunk;

  const onOpen = useCallback((id: string) => {
    window.dispatchEvent(id === session.key
      ? new CustomEvent('canopy:open-chat', { detail: { key: session.key } })
      : new CustomEvent('canopy:show-agent', { detail: { agentId: id, sessionKey: session.key } }));
  }, [session.key]);

  return <div className="flex h-full min-h-0 flex-col">
    <span className="sr-only" role="status" aria-live="polite">{announce}</span>
    <div title={sentence} className="flex shrink-0 items-start gap-2 border-b border-border px-4 py-3">
      <span aria-hidden="true" className="mt-[7px] h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_DOT[live.status] }} />
      <span className="line-clamp-2 min-w-0 text-[14px] leading-5 text-text">{sentence}</span>
    </div>
    <div className="min-h-0 flex-1"><AgentList tree={tree} now={now} carl={carl} onOpen={onOpen} /></div>
  </div>;
}
