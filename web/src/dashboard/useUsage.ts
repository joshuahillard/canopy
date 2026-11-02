import { useSyncExternalStore } from 'react';
import { setBudget, useBudget as useQolBudget } from '../qol/budget';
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

/** Daily cost budget in USD, or null when unset. One store with Settings and the budget warning (qol/budget.ts). */
export function useBudget(): [number | null, (v: number | null) => void] {
  return [useQolBudget(), (v) => setBudget(v != null && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null)];
}
