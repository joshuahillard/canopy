import { Activity, Check, Hand, Loader, Wrench } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import type { HookEvent as Event, Session, State } from './shared';
import { AgentCard } from './AgentCard';
import { ActivityChart, Sparkline } from './Charts';
import { MachineBadge, StatusBadge } from './StatusBadge';

type Props = {
  state: State;
  events: Event[] | null;
  range: [number, number];
  onOpen: (sessionKey: string, view: 'chat' | 'agents') => void;
};

const BUCKET_MS = 10 * 60 * 1000;
const BUCKETS = 7;

const panel: CSSProperties = {
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  borderRadius: 12,
  padding: 20,
  boxShadow: '0 1px 2px rgba(0,0,0,.3), 0 8px 24px rgba(0,0,0,.25)',
};

const sectionTitle: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600 };
const ellipsis: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };

function ms(iso: string | null | undefined): number {
  return iso ? Date.parse(iso) || 0 : 0;
}

function sameDay(a: number, b: number): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

function ago(from: number, now: number): string {
  const s = Math.max(0, Math.round((now - from) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** Counts per 10-minute bucket for the last 7 buckets ending at `now`; oldest first. */
function buckets(stamps: number[], now: number): number[] {
  const out = new Array<number>(BUCKETS).fill(0);
  const start = now - BUCKETS * BUCKET_MS;
  for (const t of stamps) {
    if (t < start || t > now) continue;
    out[Math.min(BUCKETS - 1, Math.floor((t - start) / BUCKET_MS))]++;
  }
  return out;
}

/** Event times by kind. Uses raw events when loaded, else falls back to session trails. */
function times(state: State, events: Event[] | null, kind: 'tool' | 'wait' | 'done'): number[] {
  if (events) {
    const name = kind === 'tool' ? 'PreToolUse' : kind === 'wait' ? 'Notification' : 'Stop';
    return events.filter((e) => e.event === name).map((e) => ms(e.ts));
  }
  const trailKind = kind === 'tool' ? 'tool' : kind === 'wait' ? 'message' : 'say';
  const out: number[] = [];
  for (const s of Object.values(state.sessions)) {
    const trails = [s.trail, ...Object.values(s.subagents).map((a) => a.trail)];
    for (const tr of trails) for (const t of tr) if (t.kind === trailKind) out.push(ms(t.ts));
  }
  return out;
}

function Tile(props: { icon: ReactNode; value: number; label: string; color: string; spark: number[] }) {
  return (
    <div style={{ ...panel, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: props.color }}>
        {props.icon}
        <div style={{ width: 96, height: 32 }}>
          <Sparkline values={props.spark} color={props.color} />
        </div>
      </div>
      <div style={{ fontSize: 28, fontWeight: 600, lineHeight: '32px', color: 'var(--text)' }}>{props.value}</div>
      <div style={{ fontSize: 13, color: 'var(--text-2)' }}>{props.label}</div>
    </div>
  );
}

function NeedsYou({ sessions, now, onOpen }: { sessions: Session[]; now: number; onOpen: Props['onOpen'] }) {
  return (
    <div style={{ ...panel, display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      <h2 style={sectionTitle}>Needs you</h2>
      {sessions.length === 0 ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-3)', fontSize: 14 }}>
          <Check size={16} /> Nothing is waiting on you.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {sessions.map((s) => (
            <div
              key={s.key}
              style={{ display: 'flex', alignItems: 'center', gap: 16, padding: 12, background: 'var(--surface-2)', borderRadius: 8 }}
            >
              <StatusBadge status="waiting" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 500, ...ellipsis }}>{s.project ?? s.session_id.slice(0, 8)}</div>
                <div style={{ fontSize: 13, color: 'var(--text-2)', ...ellipsis }}>{s.waiting_reason ?? 'Waiting for input'}</div>
              </div>
              <span style={{ fontSize: 12, color: 'var(--text-3)', whiteSpace: 'nowrap' }}>{ago(ms(s.last_seen), now)}</span>
              <button
                onClick={() => onOpen(s.key, 'chat')}
                style={{
                  background: 'var(--surface)',
                  color: 'var(--text)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: '8px 12px',
                  fontSize: 13,
                  fontFamily: 'inherit',
                  cursor: 'pointer',
                  transition: 'background 180ms ease-out',
                }}
              >
                Open chat
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Overview({ state, events, range, onOpen }: Props) {
  const now = range[1];
  const sessions = Object.values(state.sessions);
  const live = sessions.filter((s) => s.status !== 'ended');
  const working = live.filter((s) => s.status === 'working').length;
  const waiting = live.filter((s) => s.status === 'waiting');
  const today = sessions.filter((s) => sameDay(ms(s.last_seen), now));
  const doneToday = today.filter((s) => s.status === 'idle' || s.status === 'ended').length;
  const toolsToday = today.reduce(
    (n, s) => n + s.tool_count + Object.values(s.subagents).reduce((m, a) => m + a.tool_count, 0),
    0,
  );

  const toolStamps = times(state, events, 'tool');
  const sparkTools = buckets(toolStamps, now);
  const sparkWait = buckets(times(state, events, 'wait'), now);
  const sparkDone = buckets(times(state, events, 'done'), now);

  const hosts = Array.from(new Set(live.map((s) => s.host))).sort();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 16 }}>
        <Tile icon={<Loader size={20} />} value={working} label="Working now" color="var(--working)" spark={sparkTools} />
        <Tile icon={<Hand size={20} />} value={waiting.length} label="Waiting on you" color="var(--waiting)" spark={sparkWait} />
        <Tile icon={<Check size={20} />} value={doneToday} label="Done today" color="var(--done)" spark={sparkDone} />
        <Tile icon={<Wrench size={20} />} value={toolsToday} label="Tool calls today" color="var(--text-2)" spark={sparkTools} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 16 }}>
        <NeedsYou sessions={waiting} now={now} onOpen={onOpen} />
        <div style={{ ...panel, display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          <h2 style={sectionTitle}>Activity</h2>
          {events ? (
            <div style={{ height: 200 }}>
              <ActivityChart events={events} range={range} />
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-3)', fontSize: 14, height: 200 }}>
              <Activity size={16} /> Loading activity.
            </div>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <h2 style={sectionTitle}>Agents</h2>
        {hosts.length === 0 && <div style={{ color: 'var(--text-3)', fontSize: 14 }}>No live sessions.</div>}
        {hosts.map((host) => {
          const group = live.filter((s) => s.host === host);
          const w = group.filter((s) => s.status === 'working').length;
          const q = group.filter((s) => s.status === 'waiting').length;
          return (
            <section key={host} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-3)' }}>
                <MachineBadge host={host} />
                <span>
                  {w} working, {q} waiting
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16 }}>
                {group.map((s) => (
                  <AgentCard key={s.key} session={s} selected={false} onOpen={() => onOpen(s.key, 'chat')} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
