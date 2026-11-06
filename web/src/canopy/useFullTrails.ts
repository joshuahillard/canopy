import { useEffect, useMemo, useState } from 'react';
import type { Session } from '../shared';
import { mergeTrails, needsTrails, trailSeen, isCut, type FullTrails } from './trailMerge.ts';

// One cache for every view: a session's workers are fetched once per change, however many panels read them.
const cache = new Map<string, FullTrails>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
// Bumped RETRY_MS after a failed fetch so the views ask again, even for a worker that has finished. Bumping at the
// failure would let any render in between retry at once.
let failures = 0;
const RETRY_MS = 10_000;
const failed = () => { setTimeout(() => { failures++; listeners.forEach(l => l()); }, RETRY_MS); };

function load(session: Session): Promise<void> {
  const seen = Object.fromEntries(Object.values(session.subagents).filter(isCut).map(w => [w.agent_id, trailSeen(w)]));
  const stale = Object.entries(seen).some(([id, s]) => cache.get(session.key)?.[id]?.seen !== s);
  if (!stale) return Promise.resolve();
  const token = `${session.key}|${Object.values(seen).join(',')}`;
  const running = inflight.get(token);
  if (running) return running;
  const job = fetch(`api/trail?key=${encodeURIComponent(session.key)}`, { signal: AbortSignal.timeout(15_000) })
    .then(r => (r.ok ? r.json() : null))
    .then((body: { trails?: Record<string, FullTrails[string]['trail']> } | null) => {
      if (!body?.trails) return failed();
      cache.set(session.key, Object.fromEntries(Object.entries(body.trails).map(([id, trail]) => [id, { seen: seen[id] ?? '', trail }])));
      listeners.forEach(l => l());
    })
    .catch(failed)
    .finally(() => { inflight.delete(token); });
  inflight.set(token, job);
  return job;
}

/**
 * The session with its workers' full trails once fetched; until then the summary state as sent. Refetches, at most every
 * 2 s, when a worker's last_seen moves.
 */
export function useFullTrails(session: Session | null): Session | null {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump(n => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  const fingerprint = session ? Object.values(session.subagents).filter(isCut).map(w => `${w.agent_id}${trailSeen(w)}`).join() : '';
  useEffect(() => {
    if (!session || !needsTrails(session)) return;
    const timer = setTimeout(() => { void load(session); }, cache.has(session.key) ? 2000 : 0);
    return () => clearTimeout(timer);
  }, [session?.key, fingerprint, failures]);
  const full = session ? cache.get(session.key) : undefined;
  return useMemo(() => (session ? mergeTrails(session, full) : null), [session, full]);
}
