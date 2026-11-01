import { Clock, FileText, Pencil, Search, Terminal, Users, Wrench, Zap } from 'lucide-react';
import type { ComponentType, CSSProperties } from 'react';
import { useState } from 'react';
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

const clamp2: CSSProperties = {
  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
};
const oneLine: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

function Progress({ status, tool, waiting }: { status: Status; tool: { name: string; summary: string } | null; waiting?: string | null }) {
  let Icon: IconType = Zap;
  let text = 'Finished';
  if (status === 'waiting') text = `Waiting: ${waiting ?? 'needs you'}`;
  else if (status === 'stale') text = 'No signal';
  else if (status === 'working') {
    if (tool) { Icon = toolIcon(tool.name); text = `${tool.name} ${tool.summary}`.trim(); }
    else text = 'Thinking';
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-2)', fontSize: 13, minWidth: 0 }}>
      <Icon size={16} strokeWidth={2} />
      <span style={oneLine}>{text}</span>
    </div>
  );
}

function Stat({ Icon, value }: { Icon: IconType; value: string | number }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--text-3)', fontSize: 12 }}>
      <Icon size={14} strokeWidth={2} />
      {value}
    </span>
  );
}

export function AgentCard({ session, subagent, selected, onOpen }: {
  session: Session;
  subagent?: Subagent;
  selected?: boolean;
  onOpen: (key: string) => void;
}) {
  const [hover, setHover] = useState(false);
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

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(session.key)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(session.key); } }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        background: 'var(--surface)',
        border: `1px solid ${selected ? 'var(--working)' : 'var(--border)'}`,
        borderRadius: 12,
        padding: 16,
        display: 'flex', flexDirection: 'column', gap: 12,
        cursor: 'pointer', fontFamily: 'Inter, sans-serif', color: 'var(--text)',
        transform: hover ? 'translateY(-2px)' : 'none',
        boxShadow: hover || selected ? '0 1px 2px rgba(0,0,0,.3), 0 8px 24px rgba(0,0,0,.25)' : 'none',
        transition: 'transform 180ms ease-out, box-shadow 180ms ease-out, border-color 180ms ease-out',
        outline: 'none',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <MachineBadge host={session.host} />
          <span style={{ ...oneLine, fontSize: 14, fontWeight: 600 }}>
            {subagent ? (subagent.agent_type ?? 'agent') : (session.project ?? 'session')}
          </span>
        </div>
        <StatusBadge status={status} size="sm" />
      </div>
      <div style={{ ...clamp2, fontSize: 14, lineHeight: 1.45, minHeight: 41 }}>{title}</div>
      <Progress status={status} tool={tool} waiting={subagent ? null : session.waiting_reason} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <Stat Icon={Clock} value={elapsed(started, ended)} />
        <Stat Icon={Wrench} value={toolCount} />
        {!subagent && <Stat Icon={Users} value={subs.length} />}
      </div>
      {subs.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          {subs.map((sa) => (
            <div key={sa.agent_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, background: 'var(--surface-2)', borderRadius: 8, padding: '6px 10px' }}>
              <span style={{ ...oneLine, fontSize: 13, color: 'var(--text-2)' }}>{sa.reason ?? sa.agent_type ?? 'agent'}</span>
              <StatusBadge status={sa.status === 'working' ? 'working' : 'done'} size="sm" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
