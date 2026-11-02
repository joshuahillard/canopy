import type { Session, Tokens } from '../../shared/types';
import { costOf } from './prices.ts';

export const WORKING_WINDOW_MS = 30 * 60_000;
export const ESTIMATED_COST_BASIS = 'Estimated from tokens at list prices, includes cache reads';
export const TOKEN_BASIS = 'excluding cache reads';

type Worker = {
  status: string;
  last_seen?: string;
  updated?: string;
  started?: string;
  trail?: { ts: string }[];
};

export function isWorking(worker: Worker, now = Date.now()): boolean {
  const activity = worker.last_seen ?? worker.updated ?? worker.trail?.at(-1)?.ts ?? worker.started;
  const age = now - Date.parse(activity ?? '');
  return worker.status === 'working' && age >= 0 && age <= WORKING_WINDOW_MS;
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
  const costs = results.map(result => result.costUsd ?? (result.tokens && (result.model || session?.model) ? costOf(result.model || session?.model, result.tokens) : null));
  return {
    tokens: measured.length ? measured.reduce((sum, result) => sum + tokenCount(result.tokens), 0) : undefined,
    cost: costs.length && costs.every(cost => cost !== null) ? costs.reduce<number>((sum, cost) => sum + cost!, 0) : null,
    estimated: results.some(result => result.costUsd === undefined),
  };
}
