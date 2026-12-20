import { useEffect, useSyncExternalStore } from 'react';
import { infraAttentionCount } from './model';
import type { Card } from './types';

const STALE_MS = 60_000;
let state = { systems: 0, graph: 0 };
let fedAt = 0;
const subs = new Set<() => void>();
const set = (next: Partial<typeof state>) => {
  const merged = { ...state, ...next };
  if (merged.systems === state.systems && merged.graph === state.graph) return;
  state = merged;
  subs.forEach((f) => f());
};

/** The Systems page poll calls this with its own count. */
export function setSystemsAttention(n: number): void {
  fedAt = Date.now();
  set({ systems: n });
}

const json = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);

async function poll() {
  const fresh = Date.now() - fedAt < STALE_MS;
  const [infra, graph] = await Promise.all([fresh ? null : json('api/infra'), json('api/workgraph/attention')]);
  if (!fresh) set({ systems: Array.isArray(infra?.cards) ? infraAttentionCount(infra.cards as Card[]) : 0 });
  set({ graph: typeof graph?.count === 'number' ? graph.count : 0 });
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const snap = () => state;

export function useInfraAttention(): { systems: number; graph: number } {
  useEffect(() => {
    void poll();
    const t = setInterval(() => void poll(), STALE_MS);
    return () => clearInterval(t);
  }, []);
  return useSyncExternalStore(subscribe, snap, snap);
}
