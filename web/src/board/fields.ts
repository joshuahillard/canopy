import type { BoardCard, BoardJson } from './api';
import { parseCardMeta } from './cardText.ts';

export const FIELD_KEYS = ['owner', 'second-owner', 'client', 'type', 'priority', 'health', 'size', 'start', 'baseline-due', 'next-review', 'acceptance', 'blocked', 'blocked-reason', 'updated'] as const;
export type FieldKey = typeof FIELD_KEYS[number];
export interface CardFields { owner: string | null; owner2: string | null; client: string | null; type: string | null; priority: string | null; health: string | null; size: number | null; start: string | null; due: string | null; baseline: string | null; review: string | null; accept: string | null; blocked: boolean; reason: string | null; updated: string | null }

const LINE = /^([a-z][a-z0-9-]*):: ?(.*)$/;
const known = (line: string) => { const m = LINE.exec(line); return m && (FIELD_KEYS as readonly string[]).includes(m[1]) ? m : null; };

export function getField(text: string, key: FieldKey): string | null {
  for (const line of text.split('\n').slice(1)) {
    const m = known(line);
    if (m && m[1] === key) return m[2].trim() || null;
  }
  return null;
}

export function parseFields(text: string): CardFields {
  const g = (k: FieldKey) => getField(text, k);
  const size = parseFloat(g('size') ?? '');
  return {
    owner: g('owner'), owner2: g('second-owner'), client: g('client'), type: g('type'), priority: g('priority'), health: g('health'),
    size: Number.isFinite(size) ? size : null, start: g('start'), due: parseCardMeta(text, '1970-01-01').due, baseline: g('baseline-due'), review: g('next-review'),
    accept: g('acceptance'), blocked: g('blocked')?.toLowerCase() === 'yes', reason: g('blocked-reason'), updated: g('updated'),
  };
}

export function setField(text: string, key: FieldKey, value: string | null): string {
  const v = (value ?? '').replace(/[\r\n]+/g, ' ').trim();
  const lines = text.split('\n');
  const at = lines.findIndex((l, i) => i > 0 && known(l)?.[1] === key);
  if (!v) { if (at >= 0) lines.splice(at, 1); return lines.join('\n'); }
  if (at >= 0) lines[at] = `${key}:: ${v}`;
  else {
    let last = 0;
    lines.forEach((l, i) => { if (i > 0 && known(l)) last = i; });
    lines.splice(last + 1, 0, `${key}:: ${v}`);
  }
  return lines.join('\n');
}

export const stripFields = (text: string): string => text.split('\n').filter((l, i) => i === 0 || !known(l)).join('\n');

export const stampUpdated = (text: string, today: string): string => setField(text, 'updated', today);

/** Stamps updated:: on cards whose text changed, that moved list, or are new. Untouched cards and lists keep identity. */
export function stampBoard(prev: BoardJson | null, next: BoardJson, today: string): BoardJson {
  if (!prev) return next;
  const was = new Map<string, { text: string; list: string }>();
  for (const l of prev.lists) for (const c of l.cards) was.set(c.id, { text: c.text, list: l.id });
  let changed = false;
  const lists = next.lists.map((l) => {
    let hit = false;
    const cards = l.cards.map((c): BoardCard => {
      const p = was.get(c.id);
      if (!c.text.trim() || (p && p.text === c.text && p.list === l.id)) return c;
      const text = stampUpdated(c.text, today);
      if (text === c.text) return c;
      hit = true;
      return { ...c, text };
    });
    if (!hit) return l;
    changed = true;
    return { ...l, cards };
  });
  return changed ? { ...next, lists } : next;
}

export function readyGaps(text: string): string[] {
  const f = parseFields(text);
  return [['Start date', f.start], ['Due date', f.due], ['Size', f.size], ['Acceptance criteria', f.accept]].filter(([, v]) => v === null).map(([n]) => n as string);
}
