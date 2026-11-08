// Usage facts: fetch GET /api/usage/facts (or fall back to /api/usage) and subscribe in React.
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { sharedPollStore } from '../api';
import { useProjects } from '../projects/projects';
import { factsFromUsage, inCanopyProjects, type Facts } from './facts';
import type { UsageResponse } from './usageTypes';

const MISSING_MS = 5 * 60_000;
let missingUntil = 0;

async function getJson(url: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  let body: unknown;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
  return { status: res.status, body };
}

async function loadFacts(): Promise<Facts> {
  if (Date.now() >= missingUntil) {
    try {
      const r = await getJson('api/usage/facts');
      if (r.status >= 200 && r.status < 300 && r.body) return r.body as Facts;
      if (r.status === 404) missingUntil = Date.now() + MISSING_MS;
    } catch { /* Fall back to /api/usage below. */ }
  }
  const r = await getJson('api/usage');
  if (r.status < 200 || r.status >= 300 || !r.body) throw new Error(`Usage: ${r.status}`);
  return factsFromUsage(r.body as UsageResponse);
}

const factsStore = sharedPollStore<Facts>('api/usage/facts', 30_000, loadFacts);

export const refreshFacts = (): Promise<void> => factsStore.refresh();

export function useFacts(): Facts | null {
  const facts = useSyncExternalStore(factsStore.subscribe, factsStore.getSnapshot);
  const scanning = facts?.scanning ?? false;
  useEffect(() => {
    if (!scanning) return;
    const t = setInterval(() => void factsStore.refresh(), 3000);
    return () => clearInterval(t);
  }, [scanning]);
  const { projects, local } = useProjects();
  return useMemo(() => facts && inCanopyProjects(facts, projects, local), [facts, projects, local]);
}
