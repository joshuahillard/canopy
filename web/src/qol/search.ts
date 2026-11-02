export interface SearchHit { ts: string; kind: 'you' | 'assistant' | 'agent'; agent_id?: string; agent_type?: string; snippet: string; match: [number, number] }
export interface SearchChat { key: string; host: string; session_id: string; cwd: string | null; title: string; last: string; count: number; hits: SearchHit[] }
export interface SearchResult { q: string; chats: SearchChat[]; total: number }

export async function searchTranscripts(q: string, signal?: AbortSignal): Promise<SearchResult> {
  const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=20`, { signal });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  return res.json();
}

export interface JumpTarget { sessionKey: string; ts: string; q: string; agentId?: string }
export const JUMP_EVENT = 'canopy:jump-message';
let pending: JumpTarget | null = null;

/** The chat may mount after the open, so the target waits here until the chat takes it. */
export function requestJump(target: JumpTarget) {
  pending = target;
  window.dispatchEvent(new CustomEvent(JUMP_EVENT, { detail: target }));
}

/** A link that opens this chat and scrolls to the message at that time. */
export const messageLink = (sessionKey: string, ts: string) =>
  `${location.origin}${location.pathname}?chat=${encodeURIComponent(sessionKey)}&at=${encodeURIComponent(ts)}`;

// The app rewrites the URL on start, so read a message link's target once, as the module loads.
if (typeof location !== 'undefined') {
  const p = new URLSearchParams(location.search);
  const chat = p.get('chat');
  const at = p.get('at');
  if (chat && at && !Number.isNaN(Date.parse(at))) pending = { sessionKey: chat, ts: at, q: '' };
}

export function takeJump(sessionKey: string | undefined): JumpTarget | null {
  if (!pending || !sessionKey || pending.sessionKey !== sessionKey) return null;
  const target = pending;
  pending = null;
  return target;
}

/** Pick the message row nearest the hit time whose text holds every query term. */
export function pickRow<T extends { ts?: string; text: string }>(rows: T[], target: JumpTarget): T | undefined {
  const terms = target.q.toLowerCase().split(/\s+/).filter(Boolean);
  const at = Date.parse(target.ts);
  const distance = (row: T) => Math.abs((Date.parse(row.ts ?? '') || 0) - at);
  const matching = rows.filter((row) => terms.every((t) => row.text.toLowerCase().includes(t)));
  return matching.reduce<T | undefined>((best, row) => (!best || distance(row) < distance(best) ? row : best), undefined);
}
