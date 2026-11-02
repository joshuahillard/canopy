import { PanelRightClose } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { FlowPanel } from './FlowPanel';
import { PrStrip } from './PrStrip';
import type { Session } from './shared';
import { IconButton } from './ui';

export function RightPanel({ session, open, onClose }: { session: Session | null; open: boolean; onClose: () => void }) {
  const rootRef = useRef<HTMLElement>(null);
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
    {session ? <><div className="min-h-0 flex-1"><FlowPanel key={session.key} session={session} onClose={onClose} /></div><PrStrip key={session.key} branch={session.git_branch} /></>
      : <>
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-border pl-3 pr-1">
          <span className="text-[13px] font-medium text-text">Canopy</span>
          <IconButton icon={PanelRightClose} label="Collapse Canopy" onClick={onClose} />
        </div>
        <p className="p-4 text-[13px] text-text-2">Open a chat to see its workers.</p>
      </>}
  </aside>;
}
