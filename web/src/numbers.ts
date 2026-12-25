import type { Session, Tokens } from '../../shared/types';
import { costOf } from './prices.ts';
import { localHost } from './machines.ts';

export const WORKING_WINDOW_MS = 30 * 60_000;
export const ESTIMATED_COST_BASIS = 'Estimated from list prices. Includes input, output, cache reads and cache writes.';
export const TOKEN_BASIS = 'excluding cache reads';
export const HOME_USAGE_BASIS = 'Tokens count input, output and cache writes. Cost also counts cache reads, at list prices.';

type Worker = {
  status: string;
  last_seen?: string;
  updated?: string;
  started?: string;
  trail?: { ts: string }[];
};

export function isWorking(worker: Worker, now = Date.now()): boolean {
  const age = now - lastActivity(worker);
  // The UI clock ticks once a second, so a step that lands between ticks reads as slightly in the future.
  return worker.status === 'working' && age >= -5_000 && age <= WORKING_WINDOW_MS;
}

export function lastActivity(worker: Omit<Worker, 'status'>): number {
  return Math.max(...[worker.last_seen, worker.updated, worker.started, ...(worker.trail ?? []).map(e => e.ts)]
    .map(ts => Date.parse(ts ?? '')).filter(Number.isFinite), 0);
}

type HookWorker = Worker & { key?: string; host?: string; session_id?: string; subagents?: Record<string, Worker> };
type EngineWorker = { id: string; host?: string; claudeSessionId?: string | null; status?: string; last?: string; updated?: string; created?: string };

/** A session appears once even when both hooks and an engine report it. */
export function dashboardActivity(state: { sessions: Record<string, HookWorker> }, lives: EngineWorker[] = [], now = Date.now()) {
  const chats = new Map(Object.entries(state.sessions).map(([key, worker]) => [key, {
    key, host: worker.host ?? localHost(), status: worker.status, last: lastActivity(worker),
    subagents: Object.values(worker.subagents ?? {}),
  }]));
  for (const live of lives) {
    if (!live.status) continue;
    const host = live.host ?? localHost();
    const hook = live.claudeSessionId ? [...chats.values()].find(chat => chat.host === host && state.sessions[chat.key]?.session_id === live.claudeSessionId) : undefined;
    const key = hook?.key ?? `live:${live.id}`;
    const last = lastActivity({ updated: live.last ?? live.updated, started: live.created });
    const status = live.status === 'running' || live.status === 'starting' ? 'working'
      : live.status === 'stopped' || live.status === 'error' ? 'ended' : live.status;
    // A pending permission (live waiting) always shows, even when a later hook ping says working. Idle or quiet engines cannot dismiss hook attention states.
    const keepHook = hook && status !== 'waiting' && (hook.last > last || hook.status === 'waiting' && status === 'idle'
      || hook.status === 'stale' && !isWorking({ status, updated: new Date(last).toISOString() }, now));
    chats.set(key, { key, host, status: keepHook ? hook.status : status, last: Math.max(last, hook?.last ?? 0), subagents: hook?.subagents ?? [] });
  }
  let agentsWorking = 0;
  let waitingOnYou = 0;
  const workingHosts = new Set<string>();
  for (const chat of chats.values()) {
    const workers = [{ status: chat.status, last_seen: new Date(chat.last).toISOString() }, ...chat.subagents];
    const working = workers.filter(worker => isWorking(worker, now)).length;
    agentsWorking += working;
    if (working) workingHosts.add(chat.host);
    if (workers.some(worker => worker.status === 'waiting')) {
      waitingOnYou++;
      chat.status = 'waiting';
    }
  }
  return { agentsWorking, waitingOnYou, workingHosts: [...workingHosts], chats: [...chats.values()] };
}

export function modelShares(byModel: Record<string, number>) {
  const total = Object.values(byModel).reduce((sum, n) => sum + n, 0);
  return Object.entries(byModel).map(([model, tokens]) => ({ model, tokens, percent: total ? tokens / total * 100 : 0 }));
}

export function tokenCount(tokens?: Partial<Tokens> | null): number {
  return (tokens?.input ?? 0) + (tokens?.output ?? 0) + (tokens?.cacheWrite ?? 0) + (tokens?.cacheWrite1h ?? 0);
}

export const estimatedCost = costOf;

export function sessionCost(session: {
  model?: string | null;
  tokens?: Partial<Tokens>;
  tokensByModel?: Record<string, Tokens>;
  subagents?: Record<string, { model?: string | null; tokens?: Partial<Tokens>; tokensByModel?: Record<string, Tokens> }>;
}): number {
  return [session, ...Object.values(session.subagents ?? {})]
    .reduce((total, worker) => total + estimatedCost(worker.model, worker.tokens, worker.tokensByModel), 0);
}

/** Wall-clock duration, frozen at the last activity when a turn is no longer running. */
export function sessionDuration(worker: { status: string; started?: string; ended?: string | null; last_seen?: string; updated?: string }, now = Date.now()): number {
  const start = Date.parse(worker.started ?? '');
  const end = worker.ended ? Date.parse(worker.ended)
    : worker.status === 'working' || worker.status === 'waiting' || worker.status === 'starting' ? now
    : Date.parse(worker.last_seen ?? worker.updated ?? '');
  return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) : 0;
}

type TranscriptResult = { tokens?: Partial<Tokens>; costUsd?: number; model?: string };
export function chatTotals(session: Session | null, results: TranscriptResult[]) {
  const workers = session ? [session, ...Object.values(session.subagents)] : [];
  const hookTokens = workers.reduce((sum, worker) => sum + tokenCount(worker.tokens), 0);
  const hasHookUsage = workers.some(worker => tokenCount(worker.tokens) > 0 || worker.tokens?.cacheRead > 0 || worker.usageMessageIds?.length);
  if (hasHookUsage) return { tokens: hookTokens, cost: sessionCost(session!), estimated: true };
  const measured = results.filter(result => result.tokens);
  const costs = results.map(result => {
    const model = result.model || session?.model;
    // Gemini runs on a Google plan and reports no cost, so it shows none.
    return result.costUsd ?? (result.tokens && model && !model.startsWith('gemini-') ? costOf(model, result.tokens) : null);
  });
  return {
    tokens: measured.length ? measured.reduce((sum, result) => sum + tokenCount(result.tokens), 0) : undefined,
    cost: costs.length && costs.every(cost => cost !== null) ? costs.reduce<number>((sum, cost) => sum + cost!, 0) : null,
    estimated: results.some(result => result.costUsd === undefined),
  };
}

/** A turn's Stop often comes seconds before the chat carries on (a stop hook, a worker's result, a message sent mid-turn),
 *  so a chat stays in Working this long after it last counted as working. Waiting and ended chats leave at once. */
export const TRAY_HOLD_MS = 45_000;
export function holdWorking(rows: { key: string; status: string }[], workingNow: Set<string>, seen: Map<string, number>, now: number): Set<string> {
  for (const k of workingNow) seen.set(k, now);
  return new Set(rows.filter((r) => workingNow.has(r.key)
    || (r.status !== 'waiting' && r.status !== 'ended' && now - (seen.get(r.key) ?? -Infinity) < TRAY_HOLD_MS)).map((r) => r.key));
}

/** A chat whose own status says working counts only while it has had activity inside the working window, the same limit the
 *  server's working count uses. Otherwise a chat whose Stop never arrived stays in Working forever. */
export const statusWorking = (row: { status: string; last: number }, now: number): boolean =>
  row.status === 'working' && now - row.last <= WORKING_WINDOW_MS;
