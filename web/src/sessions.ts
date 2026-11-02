import type { Session, State } from './shared';
import type { SessionStatus } from '../../shared/types';
import { hostNames } from './machines';

export interface SessionRow {
  key: string; session: Session; title: string; host: string; project: string;
  status: SessionStatus; startedMs: number; elapsedMs: number; elapsed: string;
  agents: number;
  activeAgents: number;
}
export interface ProjectGroup { project: string; cwd: string | null; host: string; lastSeen: string; sessions: SessionRow[] }
export interface MachineGroup { host: string; projects: ProjectGroup[]; sessionCount: number }

export function cleanTitle(ask: string | null | undefined): string {
  const t = (ask ?? '').trimStart();
  if (!t.trim()) return 'New session';
  if (t.startsWith('<')) return 'Continuing';
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length > 80 ? `${s.slice(0, 79)}…` : s;
}

export function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}


function toRow(s: Session, now: number): SessionRow {
  const startedMs = Date.parse(s.started);
  const end = s.status === 'ended' || s.status === 'stale' ? Date.parse(s.last_seen) : now;
  const elapsedMs = Math.max(0, end - startedMs);
  const subs = Object.values(s.subagents ?? {});
  return {
    key: s.key, session: s, title: cleanTitle(s.ask), host: s.host,
    project: s.project ?? 'Unknown project', status: s.status, startedMs, elapsedMs,
    elapsed: fmtElapsed(elapsedMs), agents: subs.length,
    activeAgents: subs.filter((a) => a.status === 'working').length,
  };
}

export function groupSessions(state: State, now: number = Date.now()): MachineGroup[] {
  const hosts = new Map<string, Map<string, ProjectGroup>>();
  const sessions = Object.values(state.sessions).sort((a, b) => Date.parse(b.last_seen) - Date.parse(a.last_seen));
  for (const s of sessions) {
    const row = toRow(s, now);
    const projects = hosts.get(row.host) ?? new Map<string, ProjectGroup>();
    hosts.set(row.host, projects);
    const id = `${row.project}\u0000${s.cwd ?? ''}`;
    const g = projects.get(id);
    if (g) g.sessions.push(row);
    else projects.set(id, { project: row.project, cwd: s.cwd, host: row.host, lastSeen: s.last_seen, sessions: [row] });
  }
  const order = hostNames();
  const rank = (h: string) => (order.includes(h) ? order.indexOf(h) : order.length);
  return [...hosts.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([host, projects]) => {
      const list = [...projects.values()].sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen));
      return { host, projects: list, sessionCount: list.reduce((n, p) => n + p.sessions.length, 0) };
    });
}
