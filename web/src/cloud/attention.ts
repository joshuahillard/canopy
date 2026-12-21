import { useEffect, useSyncExternalStore } from 'react';

const STALE_MS = 60_000;
let count = 0;
let fedAt = 0;
const subs = new Set<() => void>();
const set = (n: number) => { if (n === count) return; count = n; subs.forEach((f) => f()); };

/** The Cloud agents page poll calls this with its own needs count. */
export function setCloudAttention(n: number): void {
  fedAt = Date.now();
  set(n);
}

async function poll() {
  if (Date.now() - fedAt < STALE_MS) return;
  const startedFeed = fedAt;
  const d = await fetch('api/cloud-fleet').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (fedAt !== startedFeed) return;
  set(Array.isArray(d?.needs) ? d.needs.length : 0);
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const snap = () => count;

export function useCloudAttention(): number {
  useEffect(() => {
    void poll();
    const t = setInterval(() => void poll(), STALE_MS);
    return () => clearInterval(t);
  }, []);
  return useSyncExternalStore(subscribe, snap, snap);
}
