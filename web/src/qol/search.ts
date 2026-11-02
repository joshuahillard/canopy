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
let pending: (JumpTarget & { at: number }) | null = null;
/** A jump nobody took in this long belongs to a chat Josh navigated away from. */
const PENDING_MS = 20_000;

/** The chat may mount after the open, so the target waits here until the chat takes it. */
export function requestJump(target: JumpTarget) {
  pending = { ...target, at: Date.now() };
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
  if (chat && at && !Number.isNaN(Date.parse(at))) pending = { sessionKey: chat, ts: at, q: '', at: Date.now() };
}

/** The chat pane passes every key it answers to (hook key and live:<id>). */
export function takeJump(sessionKeys: (string | undefined)[]): JumpTarget | null {
  if (pending && Date.now() - pending.at > PENDING_MS) pending = null;
  if (!pending || !sessionKeys.includes(pending.sessionKey)) return null;
  const { at: _, ...target } = pending;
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

/** The words around the first search term that the title does not show, so a palette row can say why it matched. */
export function matchSnippet(title: string, body: string, terms: string[]): { text: string; match: [number, number] } | null {
  const flat = body.replace(/\s+/g, ' ').trim();
  // A case-blind regex keeps offsets on the original text, which toLowerCase can lengthen.
  const re = (t: string) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const term = terms.find((t) => !re(t).test(title) && re(t).test(flat));
  if (!term) return null;
  const m = re(term).exec(flat)!;
  const at = m.index, len = m[0].length;
  // Start up to 40 characters back, at a word if one starts there, so the mark stays inside two lines.
  let from = Math.max(0, at - 40);
  const space = flat.indexOf(' ', from);
  if (from > 0 && space >= 0 && space < at) from = space + 1;
  const to = Math.min(flat.length, at + len + 90);
  const lead = from > 0 ? '…' : '';
  const start = lead.length + at - from;
  return { text: `${lead}${flat.slice(from, to)}${to < flat.length ? '…' : ''}`, match: [start, start + len] };
}
