import { BookOpen, Crosshair } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '../shared';
import { Flow } from '../Flow';
import { usePageVisible } from '../LeafDrift';
import { Segmented } from '../ui';
import { useReducedMotionLive } from '../ui/motion';
import { buildTree, followSentence, treeMoments } from './treeModel.ts';
import { TreeArt } from './TreeArt';
import { Legend } from './Legend';
import { Scrubber, clockTime, smallButton } from './Scrubber';

type View = 'tree' | 'list';
const VIEW_OPTIONS: { value: View; label: string }[] = [{ value: 'tree', label: 'Tree' }, { value: 'list', label: 'List' }];

function usePersisted<T extends string>(key: string, fallback: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => (localStorage.getItem(key) as T | null) ?? fallback);
  const set = useCallback((v: T) => { localStorage.setItem(key, v); setValue(v); }, [key]);
  return [value, set];
}

export function CanopyTree({ session, liveId }: { session: Session; liveId: string | null }) {
  const [view, setView] = usePersisted<View>('canopy.treeView', 'tree');
  const [followRaw, setFollow] = usePersisted<'on' | 'off'>('canopy.follow', 'on');
  const follow = followRaw !== 'off';
  const [legendOpen, setLegendOpen] = useState(false);
  const [replayAt, setReplayAt] = useState<number | undefined>();
  const [selected, setSelected] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const reduced = useReducedMotionLive();
  const visible = usePageVisible();
  const legendButton = useRef<HTMLButtonElement>(null);
  const legendPanel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!visible) return;
    setNow(Date.now());
    const timer = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    return () => clearInterval(timer);
  }, [visible]);

  useEffect(() => { setReplayAt(undefined); setSelected(null); }, [session.key]);

  useEffect(() => {
    if (!legendOpen) return;
    const close = () => { setLegendOpen(false); legendButton.current?.focus(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!legendPanel.current?.contains(target) && !legendButton.current?.contains(target)) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [legendOpen]);

  const tree = useMemo(() => buildTree(session, { at: replayAt ?? now, now }), [session, replayAt, now]);
  const moments = useMemo(() => treeMoments(session), [session]);
  const replaying = replayAt !== undefined;
  const sentence = `${replaying ? `At ${clockTime(replayAt)}: ` : ''}${followSentence(tree, now)}`;
  // Screen readers hear a change of worker, status or step, not every tick of the age or the replay.
  const announce = replaying ? '' : followSentence(tree, now).replace(/, (\d+h )?\d+[smh] in\./, '.');

  const onOpen = useCallback((id: string) => {
    window.dispatchEvent(id === session.key
      ? new CustomEvent('canopy:open-chat', { detail: { key: session.key } })
      : new CustomEvent('canopy:show-agent', { detail: { agentId: id, sessionKey: session.key } }));
  }, [session.key]);

  return <div className="flex h-full min-h-0 flex-col">
    <div className="relative flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
      <Segmented value={view} options={VIEW_OPTIONS} onChange={setView} />
      <div className="flex-1" />
      <button type="button" aria-pressed={follow} className={`${smallButton} gap-1 px-2 text-[12px] ${follow ? 'text-text' : 'text-text-3'}`}
        title="Keep the newest running branch in view" onClick={() => setFollow(follow ? 'off' : 'on')}>
        <Crosshair size={14} aria-hidden="true" />Follow
      </button>
      <button ref={legendButton} type="button" aria-label="Legend" title="Legend" aria-expanded={legendOpen} aria-haspopup="dialog"
        className={`${smallButton} w-7 ${legendOpen ? 'bg-hover text-text' : ''}`} onClick={() => setLegendOpen(o => !o)}>
        <BookOpen size={14} />
      </button>
      {legendOpen && <div ref={legendPanel} role="dialog" aria-label="Legend"
        className="glass absolute right-2 top-full z-20 mt-1 w-72 rounded-[8px] p-3">
        <Legend />
      </div>}
    </div>
    <span className="sr-only" role="status" aria-live="polite">{announce}</span>
    <div title={sentence} className="shrink-0 line-clamp-2 min-h-[30px] px-3 py-1.5 text-[13px] leading-[18px] text-text-2">{sentence}</div>
    {view === 'tree'
      ? <>
        <div className="min-h-0 flex-1">
          <TreeArt tree={tree} now={now} replaying={replaying} follow={follow} reduced={reduced} selected={selected} onSelect={setSelected} onOpen={onOpen} />
        </div>
        <Scrubber key={session.key} start={tree.start} end={Math.max(now, tree.start + 1)} moments={moments} at={replayAt} onChange={setReplayAt} />
      </>
      : <div className="min-h-0 flex-1"><Flow session={session} liveId={liveId} /></div>}
  </div>;
}
