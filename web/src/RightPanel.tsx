import { PanelRightClose } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { FlowPanel } from './FlowPanel';
import { PrStrip } from './PrStrip';
import { emptyState, reduce, type Session } from './shared';
import { liveIdFromKey } from './api';
import { useLiveSessions } from './useSession';
import { IconButton } from './ui';

export function RightPanel({ session, open, onClose }: { session: Session | null; open: boolean; onClose: () => void }) {
  const rootRef = useRef<HTMLElement>(null);
  const { sessions } = useLiveSessions();
  const chatKey = new URLSearchParams(location.search).get('chat');
  const managed = sessions.find(s => s.id === liveIdFromKey(chatKey));
  const current = session ?? (managed ? {
    ...reduce(emptyState(), { event: 'SessionStart', session_id: managed.claudeSessionId ?? managed.id, host: managed.host, ts: managed.created, model: managed.model ?? undefined, cwd: managed.cwd }).sessions[`${managed.host}:${managed.claudeSessionId ?? managed.id}`],
    key: `live:${managed.id}`, last_seen: managed.updated,
    status: managed.status === 'working' || managed.status === 'starting' ? 'working' : managed.status === 'waiting' ? 'waiting' : 'idle',
  } as Session : null);
  useLayoutEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const root = rootRef.current;
    return () => {
      const active = document.activeElement;
      if (active !== document.body && !root?.contains(active)) return;
      if (prev?.isConnected && !root?.contains(prev)) prev.focus();
      else document.querySelector<HTMLElement>('[aria-label="Toggle right panel"]')?.focus();
    };
  }, [open]);
  if (!open) return null;
  return <aside ref={rootRef} aria-label="Canopy panel" className="flex h-full min-h-0 min-w-0 shrink-0 flex-col border-l border-border bg-surface" style={{ width: 'min(var(--panel-w, 400px), 100vw)' }}>
    {current ? <><div className="min-h-0 flex-1"><FlowPanel key={current.key} session={current} onClose={onClose} /></div><PrStrip key={current.key} branch={current.git_branch} /></>
      : <>
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-border pl-3 pr-1">
          <span className="text-[13px] font-medium text-text">Canopy</span>
          <IconButton icon={PanelRightClose} label="Collapse Canopy" onClick={onClose} />
        </div>
        <p className="p-4 text-[13px] text-text-2">{chatKey ? 'No workers in this chat' : 'Open a chat to see its workers.'}</p>
      </>}
  </aside>;
}
