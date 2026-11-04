type Live = { id: string; host?: string; claudeSessionId?: string | null };
type Hook = { key: string; host?: string; session_id?: string };

/** Every key one chat can have: live:<id> until its first hook arrives, then the hook session key. */
export function chatAliases(key: string, lives: readonly Live[], sessions: Record<string, Hook>): string[] {
  const out = new Set([key]);
  const hooks = Object.values(sessions);
  const live = key.startsWith('live:') ? lives.find((l) => `live:${l.id}` === key) : undefined;
  if (live?.claudeSessionId) {
    const hook = hooks.find((s) => s.host === live.host && s.session_id === live.claudeSessionId);
    if (hook) out.add(hook.key);
  }
  const hook = hooks.find((s) => s.key === key);
  if (hook) {
    for (const l of lives) if (l.claudeSessionId && l.claudeSessionId === hook.session_id && l.host === hook.host) out.add(`live:${l.id}`);
  }
  return [...out];
}

/** The open tab that already shows this chat, under either of its keys, or null. */
export function openTabFor(tabs: readonly string[], key: string, lives: readonly Live[], sessions: Record<string, Hook>): string | null {
  if (tabs.includes(key)) return key;
  const alias = chatAliases(key, lives, sessions);
  return tabs.find((t) => alias.includes(t)) ?? null;
}
