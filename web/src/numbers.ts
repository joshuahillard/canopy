import type { Tokens } from '../../shared/types';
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
