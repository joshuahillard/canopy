import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ChevronRight, FileText, MessageSquare, Pencil, Search, Send, Terminal, Users, Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Session, State, Subagent, Trail } from './shared';
import { MachineBadge, StatusBadge } from './StatusBadge';

const TOOL_ICONS: Record<string, LucideIcon> = {
  Bash: Terminal, Read: FileText, Edit: Pencil, Write: Pencil, Grep: Search, Glob: Search, Agent: Users,
};

type Item =
  | { type: 'ask' | 'say'; key: string; trail: Trail }
  | { type: 'tool'; key: string; trail: Trail; result: Trail | null }
  | { type: 'dispatch'; key: string; trail: Trail; sub: Subagent | null }
  | { type: 'divider'; key: string; iteration: number };

const panel = { borderRadius: 12, border: '1px solid var(--border)' } as const;

function fmtDuration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

function fmtTime(ts: string) {
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function buildItems(session: Session): Item[] {
  const main = session.trail.filter((t) => !t.agent_id);
  const dones = new Map<string, Trail>();
  for (const t of main) if (t.kind === 'tool_done' && t.tool_use_id) dones.set(t.tool_use_id, t);

  const unmatched = Object.values(session.subagents).sort((a, b) => a.started.localeCompare(b.started));
  const take = (d: Trail): Subagent | null => {
    const head = d.text.slice(0, 80);
    let i = head ? unmatched.findIndex((s) => s.prompt?.startsWith(head)) : -1;
    if (i < 0) i = unmatched.findIndex((s) => s.started >= d.ts);
    return i < 0 ? null : unmatched.splice(i, 1)[0];
  };

  const items: Item[] = [];
  main.forEach((t, n) => {
    if (t.kind === 'start' || t.kind === 'end' || t.kind === 'tool_done') return;
    if (t.kind === 'tool' && t.tool_name === 'Agent') return;
    const key = `${n}-${t.ts}`;
    if (t.kind === 'ask') {
      if (t.iteration > 1) items.push({ type: 'divider', key: `d${n}`, iteration: t.iteration });
      items.push({ type: 'ask', key, trail: t });
    } else if (t.kind === 'say' || t.kind === 'message') items.push({ type: 'say', key, trail: t });
    else if (t.kind === 'dispatch') items.push({ type: 'dispatch', key, trail: t, sub: take(t) });
    else if (t.kind === 'tool') {
      items.push({ type: 'tool', key, trail: t, result: (t.tool_use_id && dones.get(t.tool_use_id)) || null });
    }
  });
  return items;
}

function ToolRow({ trail, result, compact }: { trail: Trail; result: Trail | null; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const name = trail.tool_name ?? 'Tool';
  const Icon = TOOL_ICONS[name] ?? Wrench;
  const isCmd = name === 'Bash';
  return (
    <div style={{ margin: compact ? '2px 0' : '4px 0' }}>
      <button
        onClick={() => result && setOpen(!open)}
        aria-expanded={open}
        style={{
          display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left',
          padding: '6px 8px', borderRadius: 8, background: 'transparent', border: 'none',
          color: 'var(--text-2)', cursor: result ? 'pointer' : 'default', fontSize: 13,
          fontFamily: 'inherit', transition: 'background 180ms ease-out',
        }}
        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--surface-2)')}
        onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
      >
        <ChevronRight
          size={16}
          style={{
            flexShrink: 0, opacity: result ? 1 : 0.25,
            transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 180ms ease-out',
          }}
        />
        <Icon size={16} style={{ flexShrink: 0, color: 'var(--text-3)' }} />
        <span style={{ color: 'var(--text)', fontWeight: 500, flexShrink: 0 }}>{name}</span>
        {isCmd ? (
          <code
            style={{
              fontFamily: 'inherit', fontSize: 13, background: 'var(--surface-2)', borderRadius: 8,
              padding: '2px 8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
            }}
          >
            {trail.text}
          </code>
        ) : (
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
            {trail.text}
          </span>
        )}
        {!result && <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-3)' }}>running</span>}
      </button>
      {open && result && (
        <div
          style={{
            margin: '4px 0 4px 40px', padding: '8px 12px', borderRadius: 8, background: 'var(--surface-2)',
            border: '1px solid var(--border)', fontSize: 13, color: 'var(--text-2)',
            whiteSpace: 'pre-wrap', wordBreak: 'break-word',
          }}
        >
          {result.text || 'No output.'}
        </div>
      )}
    </div>
  );
}

function MiniTrail({ sub }: { sub: Subagent }) {
  const dones = new Map<string, Trail>();
  for (const t of sub.trail) if (t.kind === 'tool_done' && t.tool_use_id) dones.set(t.tool_use_id, t);
  const rows = sub.trail.filter((t) => t.kind === 'tool' || t.kind === 'say' || t.kind === 'message' || t.kind === 'end');
  if (!rows.length) return <div style={{ fontSize: 13, color: 'var(--text-3)' }}>No activity yet.</div>;
  return (
    <div>
      {rows.map((t, i) =>
        t.kind === 'tool' ? (
          <ToolRow key={i} trail={t} result={(t.tool_use_id && dones.get(t.tool_use_id)) || null} compact />
        ) : (
          <p key={i} style={{ margin: '6px 8px', fontSize: 13, color: 'var(--text-2)', whiteSpace: 'pre-wrap' }}>
            {t.text}
          </p>
        ),
      )}
    </div>
  );
}

function DispatchCard({ trail, sub }: { trail: Trail; sub: Subagent | null }) {
  const title = sub?.reason ?? sub?.description ?? null;
  return (
    <div
      style={{
        ...panel, background: 'var(--surface)', padding: 16, margin: '12px 0 12px 24px',
        boxShadow: '0 1px 2px rgba(0,0,0,.3), 0 8px 24px rgba(0,0,0,.25)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Users size={16} style={{ color: 'var(--text-3)', flexShrink: 0 }} />
        <span style={{ fontSize: 14, fontWeight: 600, flex: 1, minWidth: 0 }}>
          {title ?? 'Dispatch without a Reason line'}
        </span>
        {sub?.agent_type && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{sub.agent_type}</span>}
        {sub ? (
          <StatusBadge status={sub.status} />
        ) : (
          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>Starting</span>
        )}
      </div>
      {!sub?.reason && trail.text && (
        <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--text-2)' }}>
          {trail.text.length > 160 ? `${trail.text.slice(0, 160)}...` : trail.text}
        </p>
      )}
      {sub && (
        <div style={{ marginTop: 12, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
          <MiniTrail sub={sub} />
        </div>
      )}
    </div>
  );
}

function Divider({ iteration }: { iteration: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '24px 0 8px', color: 'var(--text-3)', fontSize: 12 }}>
      <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
      <span>Iteration {iteration}</span>
      <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
    </div>
  );
}

export function Chat({ session, state, live }: { session: Session | null; state: State; live: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Re-read the session from state so replay and live updates both reach this view.
  const current = session ? state.sessions[session.key] ?? session : null;
  const items = useMemo(() => (current ? buildItems(current) : []), [current]);

  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live]);

  const trailLen = current?.trail.length ?? 0;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [trailLen, current?.key]);

  useEffect(() => {
    pinned.current = true;
    setAway(false);
  }, [current?.key]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    pinned.current = atBottom;
    setAway(!atBottom);
  };

  const jump = () => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  if (!current) {
    return (
      <div
        style={{
          ...panel, background: 'var(--surface)', minHeight: 360, display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', gap: 8, textAlign: 'center', padding: 20,
        }}
      >
        <MessageSquare size={20} style={{ color: 'var(--text-3)' }} />
        <div style={{ fontSize: 16, fontWeight: 600 }}>No session selected</div>
        <div style={{ fontSize: 13, color: 'var(--text-2)' }}>Pick an agent from Overview or Agents to read its chat.</div>
      </div>
    );
  }

  const finished = current.status === 'ended' || current.status === 'stale';
  const endMs = live && !finished ? now : new Date(current.last_seen).getTime();
  const elapsed = fmtDuration(endMs - new Date(current.started).getTime());

  return (
    <div
      style={{
        ...panel, background: 'var(--surface)', display: 'flex', flexDirection: 'column',
        height: 'calc(100vh - 220px)', minHeight: 420, overflow: 'hidden', position: 'relative',
      }}
    >
      <header
        style={{
          display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12, padding: '16px 20px',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <span style={{ fontSize: 16, fontWeight: 600 }}>{current.project ?? 'Unknown project'}</span>
        <MachineBadge host={current.host} />
        {current.model && <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{current.model}</span>}
        <StatusBadge status={current.status} />
        <span style={{ marginLeft: 'auto', fontSize: 13, color: 'var(--text-3)' }}>
          Started {fmtTime(current.started)} &middot; {elapsed}
        </span>
      </header>

      <div ref={scroller} onScroll={onScroll} style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
        {items.length === 0 && (
          <div style={{ fontSize: 13, color: 'var(--text-3)', textAlign: 'center', padding: 24 }}>
            Nothing recorded for this session yet.
          </div>
        )}
        {items.map((it) => {
          switch (it.type) {
            case 'divider':
              return <Divider key={it.key} iteration={it.iteration} />;
            case 'ask':
              return (
                <div key={it.key} style={{ display: 'flex', justifyContent: 'flex-end', margin: '12px 0' }}>
                  <div
                    style={{
                      maxWidth: '72%', background: 'var(--surface-2)', borderRadius: 12, padding: '10px 14px',
                      fontSize: 14, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                    }}
                  >
                    {it.trail.text}
                    <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 4, textAlign: 'right' }}>
                      {fmtTime(it.trail.ts)}
                    </div>
                  </div>
                </div>
              );
            case 'say':
              return (
                <div key={it.key} style={{ display: 'flex', justifyContent: 'flex-start', margin: '12px 0' }}>
                  <div
                    style={{
                      maxWidth: '80%', background: 'var(--surface)', border: '1px solid var(--border)',
                      borderRadius: 12, padding: '10px 14px', fontSize: 14, whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                    }}
                  >
                    {it.trail.text}
                    <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 4 }}>{fmtTime(it.trail.ts)}</div>
                  </div>
                </div>
              );
            case 'tool':
              return <ToolRow key={it.key} trail={it.trail} result={it.result} />;
            case 'dispatch':
              return <DispatchCard key={it.key} trail={it.trail} sub={it.sub} />;
          }
        })}
      </div>

      {away && (
        <button
          onClick={jump}
          style={{
            position: 'absolute', right: 24, bottom: 120, display: 'flex', alignItems: 'center', gap: 6,
            padding: '8px 12px', borderRadius: 999, border: '1px solid var(--border)',
            background: 'var(--surface-2)', color: 'var(--text)', fontSize: 13, cursor: 'pointer',
            fontFamily: 'inherit', boxShadow: '0 1px 2px rgba(0,0,0,.3), 0 8px 24px rgba(0,0,0,.25)',
          }}
        >
          <ArrowDown size={16} /> Jump to latest
        </button>
      )}

      <div style={{ borderTop: '1px solid var(--border)', padding: '12px 20px 16px' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            disabled
            placeholder="Message this session"
            aria-label="Message this session"
            style={{
              flex: 1, padding: '10px 14px', borderRadius: 8, border: '1px solid var(--border)',
              background: 'var(--surface-2)', color: 'var(--text)', fontSize: 14, fontFamily: 'inherit',
              opacity: 0.6, cursor: 'not-allowed',
            }}
          />
          <button
            disabled
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '10px 16px', borderRadius: 8,
              border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--text-2)',
              fontSize: 14, fontFamily: 'inherit', opacity: 0.6, cursor: 'not-allowed',
            }}
          >
            <Send size={16} /> Send
          </button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 8 }}>
          Sending to a session arrives in the next slice.
        </div>
      </div>
    </div>
  );
}
