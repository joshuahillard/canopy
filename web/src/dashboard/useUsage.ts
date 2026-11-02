import { useCallback, useState, useSyncExternalStore } from 'react';
import { sharedPollStore } from '../api';
import type { ReposResponse, UsageResponse } from './usageTypes';

const usageStore = sharedPollStore<UsageResponse>('api/usage', 30_000);
// The server caches git counts; a short poll picks up folders found later in the first usage scan.
const reposStore = sharedPollStore<ReposResponse>('api/repos', 120_000);

export function useUsage(): UsageResponse | null {
  return useSyncExternalStore(usageStore.subscribe, usageStore.getSnapshot);
}

export function useRepos(): ReposResponse | null {
  return useSyncExternalStore(reposStore.subscribe, reposStore.getSnapshot);
}

const BUDGET_KEY = 'canopy.dashboard.budget';

/** Daily cost budget in USD, or null when unset. Shared by every widget through localStorage. */
export function useBudget(): [number | null, (v: number | null) => void] {
  const [budget, setBudget] = useState<number | null>(() => {
    const v = Number(localStorage.getItem(BUDGET_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  });
  const set = useCallback((v: number | null) => {
    const next = v != null && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null;
    if (next == null) localStorage.removeItem(BUDGET_KEY); else localStorage.setItem(BUDGET_KEY, String(next));
    setBudget(next);
  }, []);
  return [budget, set];
}
