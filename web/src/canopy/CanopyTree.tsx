import { Crosshair } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '../shared';
import { Flow } from '../Flow';
import { usePageVisible } from '../LeafDrift';
import { Segmented } from '../ui';
import { useReducedMotionLive } from '../ui/motion';
import { buildTree, followSentence, type BranchStatus } from './treeModel.ts';
import { Timeline } from './Timeline';
import { Legend, smallButton } from './Legend';

type View = 'lanes' | 'list';
const VIEW_OPTIONS: { value: View; label: string }[] = [{ value: 'lanes', label: 'Lanes' }, { value: 'list', label: 'List' }];
const STATUS_DOT: Record<BranchStatus, string> = { running: 'var(--working)', quiet: 'var(--waiting)', waiting: 'var(--waiting)', done: 'var(--text-3)', failed: 'var(--stale)' };

function usePersisted<T extends string>(key: string, fallback: T, allowed?: readonly T[]): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const stored = localStorage.getItem(key) as T | null;
    return stored && (!allowed || allowed.includes(stored)) ? stored : fallback;
  });
  const set = useCallback((v: T) => { localStorage.setItem(key, v); setValue(v); }, [key]);
  return [value, set];
}

export function CanopyTree({ session, liveId }: { session: Session; liveId: string | null }) {
  const [view, setView] = usePersisted<View>('canopy.view', 'lanes', ['lanes', 'list']);
  const [followRaw, setFollow] = usePersisted<'on' | 'off'>('canopy.follow', 'on');
  const follow = followRaw !== 'off';
  const [legendRaw, setLegend] = usePersisted<'open' | 'closed'>('canopy.legend', 'open');
  const legendOpen = legendRaw !== 'closed';
  const [selected, setSelected] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const reduced = useReducedMotionLive();
  const visible = usePageVisible();

  useEffect(() => {
    if (!visible) return;
    setNow(Date.now());
    const timer = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    return () => clearInterval(timer);
  }, [visible]);

  useEffect(() => { setSelected(null); }, [session.key]);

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
    <div className="flex h-9 shrink-0 items-center gap-2 px-2">
      <Segmented value={view} options={VIEW_OPTIONS} onChange={setView} />
      <div className="flex-1" />
      <button type="button" aria-pressed={follow} className={`${smallButton} gap-1 px-2 text-[12px] ${follow ? 'text-text' : 'text-text-3'}`}
        title="Keep now in view while agents run" onClick={() => setFollow(follow ? 'off' : 'on')}>
        <Crosshair size={14} aria-hidden="true" />Follow
      </button>
    </div>
    <span className="sr-only" role="status" aria-live="polite">{announce}</span>
    <div title={sentence} className="flex shrink-0 items-start gap-2 border-b border-border px-3 pb-2">
      <span aria-hidden="true" className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: STATUS_DOT[live.status] }} />
      <span className="line-clamp-2 min-w-0 text-[12px] leading-4 text-text-2">{sentence}</span>
    </div>
    {view === 'lanes'
      ? <>
        <div className="min-h-0 flex-1">
          <Timeline tree={tree} now={now} follow={follow} reduced={reduced} selected={selected} onSelect={setSelected} onOpen={onOpen} />
        </div>
        <Legend open={legendOpen} onToggle={() => setLegend(legendOpen ? 'closed' : 'open')} />
      </>
      : <div className="min-h-0 flex-1"><Flow session={session} liveId={liveId} /></div>}
  </div>;
}
