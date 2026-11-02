import { PanelRightClose } from 'lucide-react';
import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { FlowPanel, WorkersLoading, useWorkersLoading } from './FlowPanel';
import { PrStrip } from './PrStrip';
import { emptyState, reduce, type Session } from './shared';
import { liveIdFromKey } from './api';
import { useLiveSessions } from './useSession';
import { IconButton } from './ui';
import { trapTab } from './ui/GlassOverlay';

export function RightPanel({ session, open, modal, onClose }: { session: Session | null; open: boolean; modal: boolean; onClose: () => void }) {
  const rootRef = useRef<HTMLElement>(null);
  const { sessions } = useLiveSessions();
  const loading = useWorkersLoading();
  const chatKey = new URLSearchParams(location.search).get('chat');
  const managed = sessions.find(s => s.id === liveIdFromKey(chatKey));
  const current = session ?? (managed ? {
    ...reduce(emptyState(), { event: 'SessionStart', session_id: managed.claudeSessionId ?? managed.id, host: managed.host, ts: managed.created, model: managed.model ?? undefined, cwd: managed.cwd }).sessions[`${managed.host}:${managed.claudeSessionId ?? managed.id}`],
    key: `live:${managed.id}`, last_seen: managed.updated,
    status: managed.status === 'working' || managed.status === 'starting' ? 'working' : managed.status === 'waiting' ? 'waiting' : 'idle',
  } as Session : null);
  const opened = useRef(open);
  const opener = useRef<HTMLElement | null>(null);
  const openNow = useRef(open);
  openNow.current = open;
  // Runs again when the panel switches between docked and modal sheet while open, so a new sheet takes focus like any dialog.
  useLayoutEffect(() => {
    if (!open) return;
    const root = rootRef.current;
    const active = document.activeElement as HTMLElement | null;
    if (!root?.contains(active)) opener.current = active;
    // Focus follows a panel the user opens, not one restored on page load; a modal sheet always takes it.
    if (!opened.current || modal) root?.focus();
    opened.current = true;
    return () => {
      if (openNow.current) return; // only the mode changed; focus stays in the panel
      opened.current = false;
      const active = document.activeElement;
      if (active !== document.body && !root?.contains(active)) return;
      const prev = opener.current;
      // The chat's open button remounts after the panel closes, so look for it on the next frame.
      requestAnimationFrame(() => {
        if (prev && prev !== document.body && prev.isConnected && !root?.contains(prev)) prev.focus();
        else document.querySelector<HTMLElement>('.aw-canopy-opener')?.focus();
      });
    };
  }, [open, modal]);
  if (!open) return null;
  // As a sheet over the chat it is modal: Tab stays inside, and Escape closes it once an inner card or menu has had its turn.
  const sheet = modal ? {
    role: 'dialog', 'aria-modal': true, 'data-sheet': '',
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onClose(); }
      else trapTab(e, e.currentTarget);
    },
  } : {};
  return <aside ref={rootRef} tabIndex={-1} aria-label="Canopy panel" {...sheet} className="outline-none flex h-full min-h-0 min-w-0 shrink-0 flex-col border-l border-border bg-surface" style={{ width: 'min(var(--panel-w, 400px), 100vw)' }}>
    {current ? <><div className="min-h-0 flex-1"><FlowPanel key={current.key} session={current} onClose={onClose} /></div><PrStrip key={current.key} branch={current.git_branch} /></>
      : <>
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-border pl-3 pr-1">
          <span className="text-[13px] font-medium text-text">Canopy</span>
          <IconButton icon={PanelRightClose} label="Collapse Canopy" onClick={onClose} />
        </div>
        {chatKey && loading ? <WorkersLoading /> : <p className="p-4 text-[13px] text-text-2">{chatKey ? 'No workers in this chat' : 'Open a chat to see its workers.'}</p>}
      </>}
  </aside>;
}
