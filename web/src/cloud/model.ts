import type { CloudAgent, CloudCrew, CloudFleet, CloudNeed, CloudOutput, CloudProblem, CloudRun, CloudStatus } from './types';

import { DAY, dayStart } from '../sidebarRows';
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Monday-first weekday index of a timestamp. */
const weekdayIdx = (ms: number) => (new Date(ms).getDay() + 6) % 7;
export const weekdayName = (ms: number) => WEEKDAYS[weekdayIdx(ms)];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The n local days ending with the day of `now`, oldest first, as day-start timestamps. */
export function lastDays(now: number, n: number): number[] {
  const out: number[] = [];
  const d = new Date(dayStart(now));
  for (let i = n - 1; i >= 0; i--) { const x = new Date(d); x.setDate(x.getDate() - i); out.push(x.getTime()); }
  return out;
}
const dayIndex = (days: number[], at: number) => {
  const s = dayStart(at);
  return days.findIndex((d) => d === s);
};

export const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(' AM', ' am').replace(' PM', ' pm');
/** Today reads as a time, within a week as "Mon 7:30 am", otherwise "Dec 19". */
export function fmtWhen(ms: number | null, now: number): string {
  if (ms == null) return '';
  if (dayStart(ms) === dayStart(now)) return fmtTime(ms);
  if (Math.abs(dayStart(ms) - dayStart(now)) <= 6 * DAY) return `${weekdayName(ms)} ${fmtTime(ms)}`;
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}
export function agoText(at: number, now: number): string {
  const m = Math.max(0, Math.floor((now - at) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const agentOf = (f: CloudFleet) => new Map(f.agents.map((a) => [a.id, a]));
const crewOfRun = (f: CloudFleet) => { const m = agentOf(f); return (r: { agent: string }) => m.get(r.agent)?.crew ?? ''; };

export type Kpi = { label: string; value: number; meta: string; spark: number[]; color: string };

/** Needs per day for the window. A need counts on every day from its report date (else its due date, clamped to today) on; undated needs count on every day; no dates at all gives a flat line. */
export function needsByDay(needs: CloudNeed[], days: number[]): number[] {
  const today = days[days.length - 1];
  const dated = (n: CloudNeed) => {
    const m = /(\d{4})-(\d{2})-(\d{2})/.exec(n.report ?? '') ?? /(\d{4})-(\d{2})-(\d{2})/.exec(n.due ?? '');
    return m ? Math.min(new Date(+m[1], +m[2] - 1, +m[3]).getTime(), today) : null;
  };
  const ds = needs.map(dated);
  if (ds.every((d) => d == null)) return days.map(() => needs.length);
  return days.map((day) => ds.filter((d) => d == null || d <= day).length);
}

export function runsByDay(f: CloudFleet, days: number[]): { day: number; total: number; byCrew: Record<string, number> }[] {
  const crewOf = crewOfRun(f);
  const out = days.map((day) => ({ day, total: 0, byCrew: {} as Record<string, number> }));
  for (const r of f.runs) {
    const i = dayIndex(days, r.at);
    if (i < 0) continue;
    const c = crewOf(r);
    out[i].total++;
    out[i].byCrew[c] = (out[i].byCrew[c] ?? 0) + 1;
  }
  return out;
}

export function kpis(f: CloudFleet, now: number): Kpi[] {
  const days = lastDays(now, 7);
  const active = f.agents.filter((a) => a.status !== 'soon');
  const soon = f.agents.length - active.length;
  const ranToday = f.agents.filter((a) => (a.days[a.days.length - 1] ?? 0) > 0).length;
  const dayRuns = days.map((_, i) => sum(f.agents.map((a) => a.days[a.days.length - days.length + i] ?? 0)));
  const activeByDay = days.map((_, i) => f.agents.filter((a) => (a.days[a.days.length - days.length + i] ?? 0) > 0).length);
  const nbd = needsByDay(f.needs, days);
  const kinds = new Map<string, number>();
  for (const n of f.needs) kinds.set(n.kind, (kinds.get(n.kind) ?? 0) + 1);
  const needMeta = [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, c]) => `${c} ${k}`).join(' · ') || 'nothing waiting';
  const pk: Record<string, number> = { harness: 0, gap: 0, flagged: 0 };
  for (const p of f.problems) pk[p.kind] = (pk[p.kind] ?? 0) + 1;
  const probByDay = days.map((d) => f.problems.filter((p) => dayStart(p.at) === d).length);
  const todayRuns = dayRuns[dayRuns.length - 1];
  const retriesToday = f.runs.filter((r) => r.retry && dayStart(r.at) === dayStart(now)).length;
  return [
    { label: 'Active agents', value: active.length, meta: `${ranToday} ran today${soon ? ` · ${soon} not started` : ''}`, spark: activeByDay, color: 'var(--accent-text)' },
    { label: 'Runs today', value: todayRuns, meta: `${ranToday} agents ran${retriesToday ? ` · ${retriesToday} retries` : ''}`, spark: dayRuns, color: 'var(--done)' },
    { label: 'Needs you', value: f.needs.length, meta: needMeta, spark: nbd, color: 'var(--waiting)' },
    { label: 'Harness lines', value: f.problems.length, meta: f.problems.length ? `${pk.harness} harness · ${pk.gap} gap · ${pk.flagged} flagged` : 'none this week', spark: probByDay, color: 'var(--stale)' },
  ];
}

export type CrewHealth = { key: CloudStatus | 'ok'; label: string };
const STATUS_RANK: Record<CloudStatus, number> = { wait: 0, stale: 1, busy: 2, ok: 3, soon: 4 };

export function crewHealth(agents: CloudAgent[]): CrewHealth {
  const has = (s: CloudStatus) => agents.some((a) => a.status === s);
  if (has('wait')) return { key: 'wait', label: 'Needs you' };
  if (has('stale')) return { key: 'stale', label: 'Stale' };
  if (has('busy')) return { key: 'busy', label: 'Running' };
  if (has('ok')) return { key: 'ok', label: 'Healthy' };
  const next = Math.min(...agents.map((a) => a.nextAt ?? Infinity));
  return { key: 'soon', label: Number.isFinite(next) ? `Starts ${weekdayName(next)}` : 'Not started' };
}

export type CrewCard = { crew: CloudCrew; agents: CloudAgent[]; health: CrewHealth; line: string; ranToday: number; next: number | null };
export function crewCards(f: CloudFleet, now: number): CrewCard[] {
  return f.crews.map((crew) => {
    const agents = f.agents.filter((a) => a.crew === crew.id);
    const lead = [...agents].sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || (b.lastAt ?? 0) - (a.lastAt ?? 0))[0];
    const nexts = agents.map((a) => a.nextAt).filter((n): n is number => n != null && n >= now - DAY);
    return {
      crew, agents, health: crewHealth(agents), line: lead?.summary ?? '',
      ranToday: agents.filter((a) => a.lastAt != null && dayStart(a.lastAt) === dayStart(now)).length,
      next: nexts.length ? Math.min(...nexts) : null,
    };
  });
}

export function fleetSort(agents: CloudAgent[]): CloudAgent[] {
  return [...agents].sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || (b.lastAt ?? 0) - (a.lastAt ?? 0) || a.name.localeCompare(b.name));
}
export function fleetFilter(agents: CloudAgent[], crews: CloudCrew[], q: string): CloudAgent[] {
  const s = q.trim().toLowerCase();
  if (!s) return agents;
  const name = new Map(crews.map((c) => [c.id, c.name.toLowerCase()]));
  return agents.filter((a) => a.name.toLowerCase().includes(s) || (name.get(a.crew) ?? '').includes(s));
}

export type OutcomeRow = { crew: CloudCrew; done: number; wait: number; skipped: number; total: number };
/** Per crew, from the agents' 7-day figures: runs, minus the crew's open needs and failures. */
export function outcomes(f: CloudFleet): OutcomeRow[] {
  return f.crews.map((crew) => {
    const ag = f.agents.filter((a) => a.crew === crew.id);
    const total = sum(ag.map((a) => a.runs7));
    const wait = Math.min(total, sum(ag.map((a) => a.needs)));
    const skipped = Math.min(total - wait, sum(ag.map((a) => a.failures)));
    return { crew, done: total - wait - skipped, wait, skipped, total };
  });
}

/** 7 weekday rows (Mon first) by hours 6 to 20. */
export const HEAT_HOURS = Array.from({ length: 15 }, (_, i) => i + 6);
export function heatmap(f: CloudFleet, now: number, nDays: number): number[][] {
  const grid = Array.from({ length: 7 }, () => HEAT_HOURS.map(() => 0));
  const from = lastDays(now, nDays)[0];
  for (const r of f.runs) {
    if (r.at < from || r.at > now + DAY) continue;
    const h = new Date(r.at).getHours();
    if (h < 6 || h > 20) continue;
    grid[weekdayIdx(r.at)][h - 6]++;
  }
  return grid;
}

export type QueueGroup = { crew: CloudCrew; needs: CloudNeed[]; severity: CloudNeed['severity'] };
const SEV_RANK = { high: 0, med: 1, low: 2 } as const;
export function needsByCrew(f: CloudFleet): QueueGroup[] {
  return f.crews.map((crew) => {
    const needs = f.needs.filter((n) => n.crew === crew.id).sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]);
    return { crew, needs, severity: needs[0]?.severity ?? 'low' };
  }).filter((g) => g.needs.length).sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]);
}

export const latestRun = (runs: CloudRun[]): CloudRun | null => runs.reduce<CloudRun | null>((m, r) => (!m || r.at > m.at ? r : m), null);

/** Runs today as 0 to 100 percent positions on the 6 am to 9 pm strip; runs outside the strip are left out. */
export function todayTicks(f: CloudFleet, now: number): { pct: number; agent: string; crew: string; at: number }[] {
  const crewOf = crewOfRun(f);
  const t0 = dayStart(now);
  return f.runs.filter((r) => r.at >= t0 + 6 * 3600000 && r.at <= t0 + 21 * 3600000 && dayStart(r.at) === t0)
    .map((r) => ({ pct: ((r.at - t0) / 3600000 - 6) / 15 * 100, agent: r.agent, crew: crewOf(r), at: r.at }));
}

export type TreeFile = { name: string; path: string; agent: string; at: number };
export type TreeFolder = { folder: string; files: TreeFile[] };
export function todayFiles(f: CloudFleet, now: number): CloudOutput[] {
  const seen = new Map<string, CloudOutput>();
  const add = (o: CloudOutput) => { if (!seen.has(o.path) || seen.get(o.path)!.at < o.at) seen.set(o.path, o); };
  f.outputs.forEach(add);
  for (const r of f.runs) if (dayStart(r.at) === dayStart(now)) for (const path of r.files) add({ path, agent: r.agent, at: r.at });
  return [...seen.values()];
}
export function outputsTree(outputs: CloudOutput[]): TreeFolder[] {
  const m = new Map<string, TreeFolder>();
  for (const o of outputs) {
    const parts = o.path.split('/');
    const depth = Math.min(2, parts.length - 1);
    const folder = depth ? parts.slice(0, depth).join('/') : '(vault root)';
    const name = parts.slice(depth).join('/');
    if (!m.has(folder)) m.set(folder, { folder, files: [] });
    m.get(folder)!.files.push({ name, path: o.path, agent: o.agent, at: o.at });
  }
  for (const t of m.values()) t.files.sort((a, b) => b.at - a.at);
  return [...m.values()].sort((a, b) => b.files.length - a.files.length || a.folder.localeCompare(b.folder));
}
/** Rows for one folder: files as they are, or one row per subfolder when the folder holds more than six. */
export function folderRows(t: TreeFolder): TreeFile[] {
  if (t.files.length <= 6) return t.files;
  const m = new Map<string, TreeFile & { count: number }>();
  for (const f of t.files) {
    const key = f.name.includes('/') ? f.name.split('/')[0] : f.name;
    const cur = m.get(key);
    if (cur) cur.count += 1;
    else m.set(key, { ...f, name: key, count: 1 });
  }
  return [...m.values()].map((r) => ({ ...r, name: r.count > 1 ? `${r.name} · ${r.count} files` : r.name }));
}

export const retryAgents = (agents: CloudAgent[]) => agents.filter((a) => a.retries > 0).sort((a, b) => b.retries - a.retries);
export const problemsNewestFirst = (p: CloudProblem[]) => [...p].sort((a, b) => b.at - a.at);

export const obsidianUrl = (vault: string | null, rel: string | null): string | null => (vault && rel ? `obsidian://open?path=${encodeURIComponent(`${vault}/${rel}`)}` : null);

export function subtitle(f: CloudFleet, now: number): string {
  const stale = f.agents.filter((a) => a.status === 'stale').length;
  const health = stale ? `${stale} stale` : 'fleet healthy';
  const n = f.needs.length;
  const d = new Date(now);
  return `${weekdayName(now)} ${MONTHS[d.getMonth()]} ${d.getDate()} · ${health} · ${n} ${n === 1 ? 'action needs' : 'actions need'} you · work vault read ${agoText(f.generatedAt, now)}`;
}

/** Points for a polyline in a w by h box, with room for a round end marker. Returns the last point too. */
export function sparkPoints(vals: number[], w: number, h: number, pad = 2): { points: string; last: [number, number] } {
  const mx = Math.max(1, ...vals);
  const pts = vals.map((v, i): [number, number] => [vals.length > 1 ? (i * w) / (vals.length - 1) : w, h - pad - (v / mx) * (h - pad * 2)]);
  return { points: pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '), last: pts[pts.length - 1] ?? [w, h - pad] };
}
