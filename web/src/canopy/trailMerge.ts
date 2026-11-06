import type { Session, Subagent, Trail } from '../shared';

export type FullTrails = Record<string, { seen: string; trail: Trail[] }>;

/** Changes whenever the worker does something, so a cached full trail knows when it is out of date. */
export const trailSeen = (w: Pick<Subagent, 'last_seen' | 'tool_count'>) => `${w.last_seen ?? ''}|${w.tool_count}`;

/**
 * True when /api/state cut this worker's trail, so a view that reads steps should fetch the rest. The server sends
 * trail_summary only on a cut worker; its total does not grow with live events, so it is no measure of the trail.
 */
export const isCut = (w: Subagent) => !!w.trail_summary;

export const needsTrails = (session: Session | null) => !!session && Object.values(session.subagents).some(isCut);

/**
 * The session with each cut worker's trail replaced by its fetched full one; same object when none applies. A fetch that
 * is behind the worker keeps working: the entries the state sent after it are appended, so a view never drops back.
 */
export function mergeTrails(session: Session, full: FullTrails | undefined): Session {
  if (!full) return session;
  let subagents: Session['subagents'] | null = null;
  for (const [id, w] of Object.entries(session.subagents)) {
    const got = full[id];
    if (!got || !isCut(w)) continue;
    const last = got.trail.at(-1)?.ts ?? '';
    const trail = got.seen === trailSeen(w) ? got.trail : [...got.trail, ...w.trail.filter(t => t.ts > last)];
    (subagents ??= { ...session.subagents })[id] = { ...w, trail };
  }
  return subagents ? { ...session, subagents } : session;
}
