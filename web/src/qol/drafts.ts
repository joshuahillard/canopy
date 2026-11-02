/** Unsent text per chat, so switching chats or reloading never loses a half-written message. */
const KEY = 'canopy.drafts';
const MAX = 50;

type Drafts = Record<string, { text: string; at: number }>;
const read = (): Drafts => {
  try { const p = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return p && typeof p === 'object' ? p : {}; } catch { return {}; }
};

export const loadDraft = (key: string | undefined) => (key ? read()[key]?.text ?? '' : '');

export function saveDraft(key: string | undefined, text: string) {
  if (!key) return;
  const all = read();
  if (text.trim()) all[key] = { text, at: Date.now() };
  else delete all[key];
  // Keep the newest drafts only, so the store cannot grow without bound.
  const kept = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept))); } catch { /* storage full: the draft stays in memory */ }
}
