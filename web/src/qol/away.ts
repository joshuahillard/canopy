import type { State } from '../shared';
import type { Change } from './notify';

export type Seen = Map<string, { last: string; subs: Map<string, string> }>;
/** The chat's own latest activity: worker events also move last_seen, so read the main trail instead. */
const mainLast = (s: State['sessions'][string]) => (s.trail ?? []).reduce((m, t) => (!t.agent_id && t.ts > m ? t.ts : m), '') || s.last_seen;
export const look = (state: State): Seen => new Map(Object.values(state.sessions).map((s) => [s.key, { last: mainLast(s), subs: new Map(Object.values(s.subagents ?? {}).map((a) => [a.agent_id, String(a.status)])) }]));

/** What happened since the look: a whole turn can start and end while away, so compare activity times, not just status. */
export function awayChanges(before: Seen, state: State): Change[] {
  const out: Change[] = [];
  for (const s of Object.values(state.sessions)) {
    const was = before.get(s.key);
    if (!was || mainLast(s) > was.last) {
      if (s.status === 'waiting') out.push({ key: s.key, kind: 'waiting', detail: s.waiting_reason ?? '' });
      else if (s.status === 'idle' || s.status === 'ended') out.push({ key: s.key, kind: 'finished', detail: '' });
    }
    // A late SubagentStop can finish a worker without moving the chat's own time, so check workers on their own.
    for (const a of Object.values(s.subagents ?? {})) if (a.status === 'done' && was?.subs.get(a.agent_id) !== 'done') out.push({ key: s.key, kind: 'agent', detail: a.description ?? '' });
  }
  return out;
}

