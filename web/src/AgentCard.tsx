import { FileText, Pencil, Search, Terminal, Users, Wrench } from 'lucide-react';
import type { ComponentType } from 'react';
import type { Session, Subagent } from './shared';
import { MachineBadge, StatusBadge, type Status } from './StatusBadge';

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
  return <div className="truncate text-[13px] text-text-2">{text}</div>;
}

export function AgentCard({ session, subagent, selected, onOpen }: {
  session: Session;
  subagent?: Subagent;
  selected?: boolean;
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
      className={`flex cursor-pointer flex-col gap-2 rounded-lg border bg-raised p-3 text-text outline-none transition-colors hover:bg-hover focus-visible:border-accent-text ${selected ? 'border-accent-text' : 'border-border'}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <MachineBadge host={session.host} />
          <span className="truncate text-xs text-text-3">
            {subagent ? (subagent.agent_type ?? 'agent') : (session.project ?? 'session')}
          </span>
        </div>
        <StatusBadge status={status} size="sm" />
      </div>
      <div className="line-clamp-2 text-sm font-medium leading-snug text-text">{title}</div>
      <Progress status={status} tool={tool} waiting={subagent ? null : session.waiting_reason} />
      <div className="text-xs text-text-3">{meta}</div>
      {subs.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-border pt-2">
          {subs.map((sa) => (
            <div key={sa.agent_id} className="flex items-center justify-between gap-2">
              <span className="truncate text-xs text-text-2">{sa.reason ?? sa.agent_type ?? 'agent'}</span>
              <StatusBadge status={sa.status === 'working' ? 'working' : 'done'} size="sm" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
