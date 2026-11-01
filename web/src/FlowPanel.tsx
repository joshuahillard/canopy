import type { KeyboardEvent } from 'react';
import type { Session } from './shared';
import { Flow } from './Flow';
import { MachineBadge, StatusBadge } from './StatusBadge';
import { Panel } from './ui';

function elapsed(from: string): string {
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(from)) / 60000));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function FlowPanel({ session, compact, selected, onSelect, onOpen }: {
  session: Session;
  compact?: boolean;
  selected?: boolean;
  onSelect?: (key: string) => void;
  onOpen?: (key: string) => void;
}) {
  const ask = session.ask ?? 'No ask yet';
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter') onOpen?.(session.key);
    else if (e.key === ' ') {
      e.preventDefault();
      onSelect?.(session.key);
    }
  };
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={!!selected}
      aria-label={`${session.project ?? 'unknown'} session, ${session.status}`}
      className="min-w-0 cursor-pointer rounded-lg"
      style={{ outline: selected ? '1px solid var(--accent-text)' : undefined }}
      onClick={() => onSelect?.(session.key)}
      onDoubleClick={() => onOpen?.(session.key)}
      onKeyDown={onKeyDown}
    >
      <Panel glass padded={false} className={compact ? 'p-2.5' : 'p-4'}>
        <div className={`flex min-w-0 items-center gap-3 ${compact ? 'mb-1.5 text-xs' : 'mb-3 text-sm'}`}>
          <MachineBadge host={session.host} />
          <span className="shrink-0 font-medium text-text">{session.project ?? 'unknown'}</span>
          <StatusBadge status={session.status} size="sm" />
          <span className="min-w-0 flex-1 truncate text-text-2" title={session.ask ?? undefined}>{ask}</span>
          <span className="shrink-0 tabular-nums text-text-3">{elapsed(session.started)}</span>
        </div>
        <Flow session={session} compact={compact} />
      </Panel>
    </div>
  );
}
