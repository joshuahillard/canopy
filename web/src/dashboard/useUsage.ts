import { useEffect, useSyncExternalStore } from 'react';
import { setBudget, useBudget as useQolBudget } from '../qol/budget';
import { sharedPollStore } from '../api';
import type { ReposResponse, UsageResponse } from './usageTypes';

const usageStore = sharedPollStore<UsageResponse>('api/usage', 30_000);
// The server caches git counts; a short poll picks up folders found later in the first usage scan.
const reposStore = sharedPollStore<ReposResponse>('api/repos', 120_000);
const REPOS_CACHE = 'canopy.repos';
function readReposCache(): ReposResponse | null {
  try {
    const raw = sessionStorage.getItem(REPOS_CACHE);
    return raw ? JSON.parse(raw) as ReposResponse : null;
  } catch {
    return null;
  }
}

/** Reads the usage scan again now, for numbers that should follow chats as they work. */
export const refreshUsage = () => usageStore.refresh();

export function useUsage(): UsageResponse | null {
  const usage = useSyncExternalStore(usageStore.subscribe, usageStore.getSnapshot);
  const scanning = usage?.scanning ?? false;
  useEffect(() => {
    if (!scanning) return;
    const t = setInterval(() => void usageStore.refresh(), 3000);
    return () => clearInterval(t);
  }, [scanning]);
  return usage;
}

/** True once the first usage request has finished, with or without data. */
export const useUsageSettled = () => useSyncExternalStore(usageStore.subscribe, usageStore.settled);

export function useRepos(): ReposResponse | null {
  const live = useSyncExternalStore(reposStore.subscribe, reposStore.getSnapshot);
  useEffect(() => {
    if (live) sessionStorage.setItem(REPOS_CACHE, JSON.stringify(live));
  }, [live]);
  return live ?? readReposCache();
}

/** Daily cost budget in USD, or null when unset. One store with Settings and the budget warning (qol/budget.ts). */
export function useBudget(): [number | null, (v: number | null) => void] {
  return [useQolBudget(), (v) => setBudget(v != null && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null)];
}
