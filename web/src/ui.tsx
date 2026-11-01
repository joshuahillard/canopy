import { createContext, useContext, useEffect, useState } from 'react';
import type { Session, Subagent } from './shared';

const NowCtx = createContext(Date.now());
export function NowProvider({ children }: { children: React.ReactNode }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return <NowCtx.Provider value={now}>{children}</NowCtx.Provider>;
}
export const useNow = () => useContext(NowCtx);

export function fmtDur(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

export function Elapsed({ since, until }: { since: string; until?: string | null }) {
  const now = useNow();
  const end = until ? Date.parse(until) : now;
  return <span className="font-mono tabular-nums">{fmtDur(end - Date.parse(since))}</span>;
}

export function Ago({ ts }: { ts: string | null }) {
  const now = useNow();
  if (!ts) return null;
  return <span className="tabular-nums">{fmtDur(now - Date.parse(ts))} ago</span>;
}

export const clock = (ts: string) => new Date(ts).toLocaleTimeString([], { hour12: false });

type Status = Session['status'] | Subagent['status'];
const CHIP: Record<Status, string> = {
  working: 'bg-accent/15 text-accent-text',
  idle: 'bg-white/5 text-faint',
  stale: 'bg-amber/15 text-amber',
  ended: 'bg-white/[0.03] text-faint/70',
  done: 'bg-white/[0.03] text-faint/70',
};
const DOT: Record<Status, string> = {
  working: 'bg-accent pulse-dot', idle: 'bg-faint', stale: 'bg-amber', ended: 'bg-faint/50', done: 'bg-faint/50',
};

export function StatusChip({ status }: { status: Status }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${CHIP[status]}`}>
      <span className={`size-1.5 rounded-full ${DOT[status]}`} />
      {status}
    </span>
  );
}

export function liveSessions(sessions: Record<string, Session>) {
  return Object.values(sessions).filter((s) => s.status !== 'ended').sort((a, b) => Date.parse(b.last_seen) - Date.parse(a.last_seen));
}
