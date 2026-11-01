import { PanelRightClose } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { FlowPanel } from './FlowPanel';
import type { Session } from './shared';
import { MachineBadge, StatusBadge } from './StatusBadge';
import { IconButton } from './ui';

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="border-b border-border px-3 py-3 last:border-b-0">
      <div className="mb-2 text-xs text-text-3">{label}</div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-3 py-1 text-[13px]">
      <span className="w-24 shrink-0 text-xs text-text-3">{label}</span>
      <span className="min-w-0 flex-1 text-text tabular-nums">{children}</span>
    </div>
  );
}

const fmt = (iso: string) => new Date(iso).toLocaleString();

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
  return (
    <aside ref={rootRef} className="flex h-full w-[380px] shrink-0 flex-col border-l border-border bg-[var(--bg)]">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border pl-3 pr-1">
        <span className="text-[13px] text-text">Agents</span>
        <IconButton icon={PanelRightClose} label="Collapse" onClick={onClose} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!session ? (
          <div className="px-3 py-3 text-[13px] text-text-3">Open a session to see its agents.</div>
        ) : (
          <>
            <Section label="Agent tree">
              <div className="overflow-auto">
                <FlowPanel session={session} compact />
              </div>
            </Section>
            <Section label="Files changed">
              <div className="text-xs text-text-3">Git status for this folder arrives in phase 2.</div>
            </Section>
            <Section label="Details">
              <Row label="Machine"><MachineBadge host={session.host} /></Row>
              <Row label="Folder"><span className="break-all font-mono text-xs">{session.cwd ?? 'unknown'}</span></Row>
              <Row label="Model">{session.model ?? 'unknown'}</Row>
              <Row label="Started">{fmt(session.started)}</Row>
              <Row label="Last seen">{fmt(session.last_seen)}</Row>
              <Row label="Status"><StatusBadge status={session.status} size="sm" /></Row>
              <Row label="Tools used">{session.tool_count}</Row>
              <Row label="Agents">{Object.keys(session.subagents).length}</Row>
              <Row label="Iterations">{session.iterations}</Row>
              <Row label="Cost"><span className="text-text-3">Not in hook data</span></Row>
            </Section>
          </>
        )}
      </div>
    </aside>
  );
}
