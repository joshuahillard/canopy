import { chatAliases } from '../chatKeys';
import { liveIdFromKey } from '../api';
import type { LiveSessionInfo } from '../api';
import { rowKeyOf } from '../shell';
import type { Session, State } from '../shared';

/** Open chat session for the status bar: matches hook keys, tab aliases, and live-only tabs before the hook lands. */
export function resolveStatusSession(
  state: State,
  lives: LiveSessionInfo[],
  fallback: Session | null,
  active: string | null | undefined,
): Session | null {
  if (active && active !== 'home') {
    for (const key of chatAliases(active, lives, state.sessions)) {
      const hook = state.sessions[key];
      if (hook) return hook;
    }
    const rowKey = rowKeyOf(active, lives, state.sessions);
    const byRow = state.sessions[rowKey];
    if (byRow) return byRow;
    const liveId = liveIdFromKey(active);
    const info = liveId ? lives.find((s) => s.id === liveId) : undefined;
    if (info?.claudeSessionId) {
      return Object.values(state.sessions).find(
        (s) => s.session_id === info.claudeSessionId && s.host === info.host,
      ) ?? null;
    }
  }
  if (!fallback) return null;
  return state.sessions[fallback.key] ?? fallback;
}
