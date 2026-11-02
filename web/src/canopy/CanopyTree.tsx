import { Crosshair } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '../shared';
import { Flow } from '../Flow';
import { usePageVisible } from '../LeafDrift';
import { Segmented } from '../ui';
import { useReducedMotionLive } from '../ui/motion';
import { buildTree, followSentence, treeMoments, type BranchStatus } from './treeModel.ts';
import { TreeArt } from './TreeArt';
import { Legend } from './Legend';
import { Scrubber, clockTime, smallButton } from './Scrubber';

type View = 'tree' | 'list';
const VIEW_OPTIONS: { value: View; label: string }[] = [{ value: 'tree', label: 'Tree' }, { value: 'list', label: 'List' }];
const STATUS_DOT: Record<BranchStatus, string> = { running: 'var(--working)', quiet: 'var(--waiting)', waiting: 'var(--waiting)', done: 'var(--text-3)', failed: 'var(--stale)' };

function usePersisted<T extends string>(key: string, fallback: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => (localStorage.getItem(key) as T | null) ?? fallback);
  const set = useCallback((v: T) => { localStorage.setItem(key, v); setValue(v); }, [key]);
  return [value, set];
}

export function CanopyTree({ session, liveId }: { session: Session; liveId: string | null }) {
  const [view, setView] = usePersisted<View>('canopy.treeView', 'tree');
  const [followRaw, setFollow] = usePersisted<'on' | 'off'>('canopy.follow', 'on');
  const follow = followRaw !== 'off';
  const [legendRaw, setLegend] = usePersisted<'open' | 'closed'>('canopy.legend', 'open');
  const legendOpen = legendRaw !== 'closed';
  const [replayAt, setReplayAt] = useState<number | undefined>();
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

  useEffect(() => { setReplayAt(undefined); setSelected(null); }, [session.key]);

  const tree = useMemo(() => buildTree(session, { at: replayAt ?? now, now }), [session, replayAt, now]);
  const moments = useMemo(() => treeMoments(session), [session]);
  const replaying = replayAt !== undefined;
  const sentence = `${replaying ? `At ${clockTime(replayAt)}: ` : ''}${followSentence(tree, now)}`;
  // Screen readers hear a change of worker, status or step, not every tick of the age or the replay.
  const announce = replaying ? '' : followSentence(tree, now).replace(/, (\d+h )?\d+[smh] in\./, '.');
  // The dot beside the sentence carries the same state the tree's tips do: blue running, amber waiting, grey settled.
  const live = tree.branches.find(b => b.status === 'running' || b.status === 'waiting') ?? tree.trunk;
  const dot = STATUS_DOT[replaying ? 'done' : live.status];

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
        title="Keep the newest running branch in view" onClick={() => setFollow(follow ? 'off' : 'on')}>
        <Crosshair size={14} aria-hidden="true" />Follow
      </button>
    </div>
    <span className="sr-only" role="status" aria-live="polite">{announce}</span>
    <div title={sentence} className="flex shrink-0 items-start gap-2 border-b border-border px-3 pb-2">
      <span aria-hidden="true" className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: dot }} />
      <span className="line-clamp-2 min-w-0 text-[12px] leading-4 text-text-2">{sentence}</span>
    </div>
    {view === 'tree'
      ? <>
        <div className="min-h-0 flex-1">
          <TreeArt tree={tree} now={now} replaying={replaying} follow={follow} reduced={reduced} selected={selected} onSelect={setSelected} onOpen={onOpen} />
        </div>
        <Legend open={legendOpen} onToggle={() => setLegend(legendOpen ? 'closed' : 'open')} />
        <Scrubber key={session.key} start={tree.start} end={Math.max(now, tree.start + 1)} moments={moments} at={replayAt} onChange={setReplayAt} />
      </>
      : <div className="min-h-0 flex-1"><Flow session={session} liveId={liveId} /></div>}
  </div>;
}
