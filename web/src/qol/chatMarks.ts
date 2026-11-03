import { useSyncExternalStore } from 'react';

/** Per-chat marks Josh sets by hand. They live in this browser, like folders and archive. */
export interface LinkedIssue { id: string; identifier: string; title: string; url: string }
export interface ChatMark { pinned?: boolean; starred?: boolean; title?: string; tags?: string[]; linear?: LinkedIssue }
export type ChatMarks = Record<string, ChatMark>;

const KEY = 'canopy.marks';
const listeners = new Set<() => void>();
let marks: ChatMarks = read();

function read(): ChatMarks {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function publish(next: ChatMarks) {
  marks = next;
  localStorage.setItem(KEY, JSON.stringify(next));
  for (const l of listeners) l();
}

// Tests load this module under Node, where there is no window.
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  marks = read();
  for (const l of listeners) l();
});

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useChatMarks = (): ChatMarks => useSyncExternalStore(subscribe, () => marks);
export const getMarks = () => marks;

export function setMark(key: string, patch: Partial<ChatMark>) {
  const merged: ChatMark = { ...marks[key], ...patch };
  if (!merged.title?.trim()) delete merged.title;
  if (!merged.tags?.length) delete merged.tags;
  if (!merged.pinned) delete merged.pinned;
  if (!merged.starred) delete merged.starred;
  if (!merged.linear) delete merged.linear;
  const next = { ...marks };
  if (Object.keys(merged).length) next[key] = merged; else delete next[key];
  publish(next);
}

/** Move a chat's marks to a new key, merging tags and keeping any title already there. */
export function moveMark(from: string, to: string) {
  const a = marks[from];
  if (!a || from === to) return;
  const b = marks[to] ?? {};
  const next = { ...marks };
  delete next[from];
  next[to] = { ...a, ...b, pinned: a.pinned || b.pinned, starred: a.starred || b.starred, tags: [...new Set([...(a.tags ?? []), ...(b.tags ?? [])])].sort() };
  if (!next[to].tags?.length) delete next[to].tags;
  publish(next);
}

export const normTag = (tag: string) => tag.trim().replace(/^#/, '').replace(/\s+/g, '-').toLowerCase().slice(0, 24);

export function toggleTag(key: string, tag: string) {
  const t = normTag(tag);
  if (!t) return;
  const tags = marks[key]?.tags ?? [];
  setMark(key, { tags: tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t].sort() });
}

/** Every tag in use, most used first. */
export function allTags(m: ChatMarks): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const mark of Object.values(m)) for (const t of mark.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

const HUES = [152, 205, 265, 330, 28, 48, 180, 290];
/** A stable hue per tag name so the same tag reads the same everywhere. */
export function tagHue(tag: string) {
  let h = 0;
  for (const c of tag) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

/** Hand-set titles win over generated synopsis titles. */
export function withMarkTitles(titles: Record<string, string>, m: ChatMarks): Record<string, string> {
  let out: Record<string, string> | null = null;
  for (const [key, mark] of Object.entries(m)) {
    if (!mark.title || titles[key] === mark.title) continue;
    out ??= { ...titles };
    out[key] = mark.title;
  }
  return out ?? titles;
}

export const STARRED_FILTER = 'starred';
export const TAG_FILTER = 'tag:';

/** Rows for a starred or tag filter, or null when the filter is something else. */
export function markFilter<T extends { key: string }>(filter: string, rows: T[], m: ChatMarks): T[] | null {
  if (filter === STARRED_FILTER) return rows.filter((r) => m[r.key]?.starred);
  if (filter.startsWith(TAG_FILTER)) {
    const tag = filter.slice(TAG_FILTER.length);
    return rows.filter((r) => m[r.key]?.tags?.includes(tag));
  }
  return null;
}
