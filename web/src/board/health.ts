// Board hygiene checks. Pure: the caller passes today (YYYY-MM-DD).
import type { BoardCard, BoardJson } from './api.ts';
import type { BoardCfg } from './boardCfg.ts';
import { cardLabel } from './cardText.ts';
import { parseFields, readyGaps } from './fields.ts';

export type IssueGroup = 'owner' | 'gaps' | 'slips' | 'stale' | 'paused' | 'done' | 'wip' | 'dupes';
export const ISSUE_LABELS: Record<IssueGroup, string> = {
  owner: 'Missing owner',
  gaps: 'Ready gaps',
  slips: 'Slips',
  stale: 'Stale',
  paused: 'Paused',
  done: 'Done but open',
  wip: 'Owner over WIP',
  dupes: 'Possible duplicates',
};
export interface Issue { group: IssueGroup; cardId: string; listId: string; title: string; reason: string }
export interface Stages { intake: string | null; nextUp: Set<string>; active: Set<string> }

const dayNum = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
const daysBetween = (from: string, to: string) => dayNum(to) - dayNum(from);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function stages(board: BoardJson, cfg: BoardCfg): Stages {
  const intake = board.lists[0]?.id ?? null;
  const byTitle = (titles: string[], guess: RegExp) => {
    const named = board.lists.filter((l) => titles.includes(l.title));
    return new Set((titles.length ? named : board.lists.filter((l) => guess.test(l.title) && l.id !== intake)).map((l) => l.id));
  };
  return {
    intake,
    nextUp: byTitle(cfg.nextUp, /next|ready|to ?do|up next/i),
    active: byTitle(cfg.active, /progress|active|doing|working|review/i),
  };
}

const words = (title: string) => new Set(title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared);
}

export function checkBoard(board: BoardJson, cfg: BoardCfg, today: string): Issue[] {
  const st = stages(board, cfg);
  const out: Issue[] = [];
  const add = (group: IssueGroup, card: BoardCard, listId: string, reason: string) =>
    out.push({ group, cardId: card.id, listId, title: cardLabel(card.text) || 'Untitled', reason });
  const weekOut = dayNum(today) + 7;
  const activeByOwner = new Map<string, number>();
  const open: { card: BoardCard; listId: string; client: string | null; words: Set<string> }[] = [];

  board.lists.forEach((list, li) => {
    for (const card of list.cards) {
      const f = parseFields(card.text);
      if (card.checked) {
        if (!list.complete) add('done', card, list.id, `Checked off but still in ${list.title}`);
        continue;
      }
      if (list.complete) continue;
      const isActive = st.active.has(list.id);
      const isNext = st.nextUp.has(list.id);
      if (li > 0 && !f.owner) add('owner', card, list.id, `No owner in ${list.title}`);
      if (isActive || isNext) {
        const gaps = readyGaps(card.text);
        if (gaps.length) add('gaps', card, list.id, `Missing ${gaps.join(', ')}`);
      }
      if (isActive && f.due && f.due <= today) {
        const late = daysBetween(f.due, today);
        add('slips', card, list.id, late === 0 ? 'Due today' : `Due ${plural(late, 'day')} ago`);
      }
      if (isNext && f.start && f.start < today) add('slips', card, list.id, `Start date passed ${plural(daysBetween(f.start, today), 'day')} ago`);
      if (f.due && f.baseline && f.due > f.baseline) add('slips', card, list.id, `Due ${plural(daysBetween(f.baseline, f.due), 'day')} after baseline`);
      const limit = isActive || isNext ? 7 : li === 0 ? 14 : 0;
      if (limit) {
        if (!f.updated) add('stale', card, list.id, 'No update stamp');
        else if (daysBetween(f.updated, today) >= limit) add('stale', card, list.id, `No update in ${plural(daysBetween(f.updated, today), 'day')}`);
      }
      if (f.blocked) {
        if (!f.reason) add('paused', card, list.id, 'Blocked without a reason');
        if (!f.review) add('paused', card, list.id, 'Blocked without a next review date');
        else if (f.review < today) add('paused', card, list.id, `Review date passed ${plural(daysBetween(f.review, today), 'day')} ago`);
        else if (dayNum(f.review) > weekOut) add('paused', card, list.id, `Review date ${plural(daysBetween(today, f.review), 'day')} out, over 7`);
      }
      if (isActive && f.owner) activeByOwner.set(f.owner, (activeByOwner.get(f.owner) ?? 0) + 1);
      open.push({ card, listId: list.id, client: f.client?.trim().toLowerCase() || null, words: words(cardLabel(card.text)) });
    }
  });

  for (const e of open) {
    if (!st.active.has(e.listId)) continue;
    const owner = parseFields(e.card.text).owner;
    const n = owner ? activeByOwner.get(owner) ?? 0 : 0;
    if (owner && n > cfg.ownerCeiling) add('wip', e.card, e.listId, `${owner} has ${n} active cards, limit ${cfg.ownerCeiling}`);
  }

  for (let i = 1; i < open.length; i++) {
    const b = open[i];
    if (!b.client) continue;
    const a = open.slice(0, i).find((x) => x.client === b.client && jaccard(x.words, b.words) >= 0.6);
    if (a) add('dupes', b.card, b.listId, `Similar to "${cardLabel(a.card.text)}"`);
  }
  return out;
}

export interface HealthSummary { open: number; points: number; overdue: number; accuracy: number | null }

export function summarize(board: BoardJson, cfg: BoardCfg, today: string): HealthSummary {
  const st = stages(board, cfg);
  let open = 0, points = 0, overdue = 0, active = 0, ready = 0;
  for (const list of board.lists) {
    if (list.complete) continue;
    const isActive = st.active.has(list.id);
    for (const card of list.cards) {
      if (card.checked) continue;
      open++;
      const f = parseFields(card.text);
      if (f.due && f.due < today) overdue++;
      if (isActive) {
        active++;
        points += f.size ?? 0;
        if (!readyGaps(card.text).length) ready++;
      }
    }
  }
  return { open, points, overdue, accuracy: active ? Math.round((ready / active) * 100) : null };
}
