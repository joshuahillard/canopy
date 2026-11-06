import { useSyncExternalStore } from 'react';

/** The daily cost budget in USD. The dashboard lane shows it as a line on the cost chart; the key is shared. */
export const BUDGET_KEY = 'canopy.dashboard.budget';
const FIRED_KEY = 'canopy.budget.fired';
const listeners = new Set<() => void>();

export function readBudget(): number | null {
  const v = Number(localStorage.getItem(BUDGET_KEY));
  return Number.isFinite(v) && v > 0 ? v : null;
}

if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === BUDGET_KEY) for (const l of listeners) l(); });

// The dashboard writes the same key without telling this module, so every read goes to storage.
export const useBudget = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, readBudget);

export function setBudget(v: number | null) {
  if (v == null || !(v > 0)) localStorage.removeItem(BUDGET_KEY); else localStorage.setItem(BUDGET_KEY, String(v));
  for (const l of listeners) l();
}

export const THRESHOLDS = [0.8, 1] as const;

/** The highest threshold crossed today that has not been announced yet, or null. */
export function nextWarning(cost: number, limit: number, fired: number[]): number | null {
  const crossed = THRESHOLDS.filter((t) => cost >= limit * t && !fired.includes(t));
  return crossed.length ? crossed[crossed.length - 1] : null;
}

export const today = () => new Date().toLocaleDateString('en-CA');

/** Thresholds already announced today for this budget; a new day or a changed budget starts empty. */
export function firedToday(budget: number): number[] {
  try {
    const p = JSON.parse(localStorage.getItem(FIRED_KEY) ?? 'null');
    return p?.day === today() && p.budget === budget && Array.isArray(p.fired) ? p.fired : [];
  } catch { return []; }
}

/** Record a threshold and every lower one, so 100% never re-announces 80%. */
export function markFired(t: number, budget: number) {
  localStorage.setItem(FIRED_KEY, JSON.stringify({ day: today(), budget, fired: THRESHOLDS.filter((x) => x <= t) }));
}
