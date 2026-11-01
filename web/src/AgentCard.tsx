import { FileText, Pencil, Search, Terminal, Users, Wrench } from 'lucide-react';
import type { ComponentType } from 'react';
import type { Session, Subagent } from './shared';
import { statusColor, type Status } from './StatusBadge';

const STATUS_LABEL: Record<Status, string> = {
  working: 'Working', waiting: 'Waiting', done: 'Done', idle: 'Idle', stale: 'Stale', ended: 'Ended',
};

function Dot({ status }: { status: Status }) {
  const label = STATUS_LABEL[status] ?? 'Idle';
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`mt-1 inline-block size-[7px] shrink-0 rounded-full ${status === 'working' ? 'animate-pulse' : ''}`}
      style={{ background: statusColor(status) }}
    />
  );
}

type IconType = ComponentType<{ size?: number; strokeWidth?: number }>;

export function toolIcon(name: string | undefined | null): IconType {
  switch (name) {
    case 'Bash': return Terminal;
    case 'Read': return FileText;
    case 'Edit': case 'Write': case 'MultiEdit': return Pencil;
    case 'Grep': case 'Glob': return Search;
    case 'Agent': case 'Task': return Users;
    default: return Wrench;
  }
}

export function elapsed(from: string, to?: string | null): string {
  const s = Math.max(0, Math.floor(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  const h = Math.floor(s / 3600);
  return `${h}h ${Math.floor((s % 3600) / 60)}m`;
}

function Progress({ status, tool, waiting }: { status: Status; tool: { name: string; summary: string } | null; waiting?: string | null }) {
  let text = 'Finished';
  if (status === 'waiting') text = `Waiting: ${waiting ?? 'needs you'}`;
  else if (status === 'stale') text = 'No signal';
  else if (status === 'working') text = tool ? `${tool.name} ${tool.summary}`.trim() : 'Thinking';
  return <div className="truncate text-xs text-text-2">{text}</div>;
}

export function AgentCard({ session, subagent, selected, hideHost = false, onOpen }: {
  session: Session;
  subagent?: Subagent;
  selected?: boolean;
  hideHost?: boolean;
  onOpen: (key: string) => void;
}) {
  const status: Status = subagent
    ? (subagent.status === 'working' ? 'working' : 'done')
    : session.status === 'idle' ? 'done' : session.status;
  const title = subagent ? (subagent.reason ?? subagent.description ?? subagent.prompt ?? '') : (session.ask ?? 'No ask yet');
  const tool = subagent ? subagent.current_tool : session.current_tool;
  const subs = subagent ? [] : Object.values(session.subagents);
  const started = subagent ? subagent.started : session.started;
  const live = status === 'working' || status === 'waiting';
  const ended = subagent ? subagent.ended : live ? null : session.last_seen;
  const toolCount = subagent ? subagent.tool_count : session.tool_count;

  const meta = [
    elapsed(started, ended),
    `${toolCount} ${toolCount === 1 ? 'tool' : 'tools'}`,
    ...(!subagent && subs.length > 0 ? [`${subs.length} ${subs.length === 1 ? 'agent' : 'agents'}`] : []),
  ].join(' · ');

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(session.key)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(session.key); } }}
      className={`flex cursor-pointer flex-col gap-2 rounded-lg border bg-raised p-4 text-text outline-none transition-colors hover:bg-hover focus-visible:border-accent-text ${selected ? 'border-accent-text' : 'border-border'}`}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="line-clamp-2 text-sm font-bold leading-snug text-text">{title}</div>
          <Dot status={status} />
        </div>
        <div className="truncate text-xs text-text-3">
          {[subagent ? (subagent.agent_type ?? 'agent') : (session.project ?? 'session'), hideHost ? null : session.host].filter(Boolean).join(' · ')}
        </div>
      </div>
      <Progress status={status} tool={tool} waiting={subagent ? null : session.waiting_reason} />
      <div className="text-xs text-text-3">{meta}</div>
      {subs.length > 0 && (
        <details className="group border-t border-border pt-1" onClick={(e) => e.stopPropagation()}>
          <summary className="flex cursor-pointer list-none items-center gap-2.5 py-2 text-xs text-text-3 [&::-webkit-details-marker]:hidden before:ml-0.5 before:size-1.5 before:shrink-0 before:-rotate-45 before:border-b-[1.5px] before:border-r-[1.5px] before:border-text-3 before:transition-transform before:duration-150 before:content-[''] group-open:before:rotate-45">
            {subs.length} {subs.length === 1 ? 'subagent' : 'subagents'}
          </summary>
          <div className="flex flex-col gap-1 pb-1">
            {subs.map((sa) => (
              <div key={sa.agent_id} className="flex items-center justify-between gap-2">
                <span className="truncate text-xs text-text-2">{sa.reason ?? sa.agent_type ?? 'agent'}</span>
                <Dot status={sa.status === 'working' ? 'working' : 'done'} />
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
