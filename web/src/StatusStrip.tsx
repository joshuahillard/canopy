import { useEffect, useRef, useState } from 'react';
import type { State } from './shared';

const MACHINES = [
  { name: 'MAIN-PC', color: 'var(--main)' },
  { name: 'STREAM-PC', color: 'var(--stream)' },
] as const;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function hms(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function StatusStrip(p: {
  connected: boolean;
  state: State;
  live: boolean;
  clock: number;
  onLive: () => void;
}) {
  const [builtAt, setBuiltAt] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      fetch('api/version')
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.json() as Promise<{ builtAt: string | null }>;
        })
        .then((v) => {
          if (alive) setBuiltAt(v.builtAt);
        })
        .catch(() => {
          if (alive) setBuiltAt(null);
        });
    };
    load();
    const id = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const sessions = Object.values(p.state.sessions);
  const count = (host: string, status: string) =>
    sessions.filter((s) => s.host === host && s.status === status).length;

  const summary = MACHINES.map(
    (m) => `${m.name}: ${count(m.name, 'working')} working, ${count(m.name, 'waiting')} waiting`,
  ).join('. ');
  const [announce, setAnnounce] = useState('');
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (last.current !== null && last.current !== summary) setAnnounce(summary);
    last.current = summary;
  }, [summary]);

  return (
    <div
      className="flex h-6 shrink-0 items-center gap-4 border-t border-border px-3 text-xs text-text-3"
      style={{ background: 'var(--bg)' }}
    >
      <span role="status" aria-live="polite" className="sr-only">{announce}</span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="inline-block size-1.5 rounded-full"
          style={{ background: p.connected ? 'var(--done)' : 'var(--stale)' }}
        />
        {p.connected ? 'Live' : 'Disconnected'}
      </span>
      {!p.live && (
        <button type="button" onClick={p.onLive} className="text-accent-text">
          Replaying. Back to live
        </button>
      )}
      {MACHINES.map((m) => (
        <span key={m.name} className="flex items-center gap-1.5 tabular-nums">
          <span aria-hidden="true" className="inline-block size-1.5 rounded-full" style={{ background: m.color }} />
          {m.name}
          <span>
            {count(m.name, 'working')} working, {count(m.name, 'waiting')} waiting
          </span>
        </span>
      ))}
      <span className="ml-auto flex items-center gap-4 tabular-nums">
        {builtAt && <span>Built {hms(new Date(builtAt).getTime())}</span>}
        <span>{hms(p.clock)}</span>
      </span>
    </div>
  );
}
