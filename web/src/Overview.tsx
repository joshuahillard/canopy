import { Check, Loader } from 'lucide-react';
import type { HookEvent as Event, Session, State } from './shared';
import { AgentCard } from './AgentCard';
import { ActivityChart, Sparkline } from './Charts';
import { MachineBadge } from './StatusBadge';
import { Button, PageHeader, Panel } from './ui';

type Props = {
  state: State;
  events: Event[] | null;
  range: [number, number];
  onOpen: (sessionKey: string, view: 'chat' | 'agents') => void;
};

const BUCKET_MS = 10 * 60 * 1000;
const BUCKETS = 7;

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

function Stat({ dot, value, label }: { dot?: string; value: number; label: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      {dot && <span className={`h-2 w-2 rounded-full ${dot}`} />}
      <span className="text-text">{value}</span>
      <span>{label}</span>
    </span>
  );
}

function NeedsYou({ sessions, now, onOpen }: { sessions: Session[]; now: number; onOpen: Props['onOpen'] }) {
  return (
    <Panel title="Needs you">
      {sessions.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-text-3">
          <Check size={16} /> Nothing is waiting on you.
        </div>
      ) : (
        <div className="flex flex-col">
          {sessions.map((s) => (
            <div key={s.key} className="flex h-12 items-center gap-3 border-t border-border first:border-t-0">
              <span className="h-2 w-2 shrink-0 rounded-full bg-waiting" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-text">{s.project ?? s.session_id.slice(0, 8)}</div>
                <div className="truncate text-xs text-text-2">{s.waiting_reason ?? 'Waiting for input'}</div>
              </div>
              <span className="whitespace-nowrap text-xs text-text-3">{ago(ms(s.last_seen), now)}</span>
              <Button onClick={() => onOpen(s.key, 'chat')}>Open chat</Button>
            </div>
          ))}
        </div>
      )}
    </Panel>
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

  const sparkTools = buckets(times(state, events, 'tool'), now);

  const hosts = Array.from(new Set(live.map((s) => s.host))).sort();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Overview"
        subtitle={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Stat dot="bg-working" value={working} label="working" />
            <Stat dot="bg-waiting" value={waiting.length} label="waiting on you" />
            <Stat dot="bg-done" value={doneToday} label="done today" />
            <span className="inline-flex items-center gap-2">
              <Stat value={toolsToday} label="tool calls today" />
              <span className="inline-block h-6 w-20 text-text-3">
                <Sparkline values={sparkTools} color="var(--text-3)" />
              </span>
            </span>
          </span>
        }
      />

      <div className="grid grid-cols-2 gap-4">
        <NeedsYou sessions={waiting} now={now} onOpen={onOpen} />
        <Panel title="Activity" className="min-w-0">
          {events ? (
            <div className="h-[200px]">
              <ActivityChart events={events} range={range} />
            </div>
          ) : (
            <div className="flex h-[200px] items-center gap-2 text-sm text-text-3">
              <Loader size={16} /> Loading activity.
            </div>
          )}
        </Panel>
      </div>

      <section className="flex flex-col gap-4">
        <h2 className="nk-panel-title">Agents</h2>
        {hosts.length === 0 && <div className="text-sm text-text-3">No live sessions.</div>}
        <div className="flex flex-col gap-6">
          {hosts.map((host) => {
            const group = live.filter((s) => s.host === host);
            const w = group.filter((s) => s.status === 'working').length;
            const q = group.filter((s) => s.status === 'waiting').length;
            return (
              <section key={host} className="flex flex-col gap-2">
                <div className="flex h-6 items-center gap-2 text-xs text-text-3">
                  <MachineBadge host={host} />
                  <span>
                    {w} working, {q} waiting
                  </span>
                </div>
                <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
                  {group.map((s) => (
                    <AgentCard key={s.key} session={s} selected={false} onOpen={() => onOpen(s.key, 'chat')} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </section>
    </div>
  );
}
