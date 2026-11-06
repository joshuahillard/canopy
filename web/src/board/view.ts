// Board view logic: filters, grouping, swimlanes, sort and drop patches. Pure.
import type { BoardCard, BoardJson } from './api.ts';
import { optColor } from './boardCfg.ts';
import type { BoardCfg, Color, GroupKey, View } from './boardCfg.ts';
import { parseFields, readyGaps, setField } from './fields.ts';
import type { CardFields, FieldKey } from './fields.ts';

export interface VCol { key: string; title: string; listId: string | null; color: Color | null; cards: BoardCard[]; points: number }
export interface VLane { key: string; title: string; cols: VCol[] }

type FieldGroup = Exclude<GroupKey, 'status'>;
const FIELD: Record<FieldGroup, keyof CardFields & FieldKey> = { owner: 'owner', client: 'client', type: 'type', priority: 'priority' };
const LABEL: Record<FieldGroup, string> = { owner: 'owner', client: 'client', type: 'type', priority: 'priority' };

export const colKey = (group: GroupKey, value: string): string => `${group}:${value}`;
const keyValue = (key: string) => key.slice(key.indexOf(':') + 1);

export function cardMatches(card: BoardCard, listId: string, board: BoardJson, cfg: BoardCfg, view: View, today: string): boolean {
  const f = parseFields(card.text);
  const fl = view.filters;
  if (view.me && f.owner !== cfg.me && f.owner2 !== cfg.me) return false;
  const any = (want: string[], have: string | null) => !want.length || (have !== null && want.includes(have));
  if (!any(fl.owner, f.owner) || !any(fl.client, f.client) || !any(fl.type, f.type) || !any(fl.priority, f.priority) || !any(fl.health, f.health)) return false;
  if (fl.blocked && !f.blocked) return false;
  if (fl.overdue) {
    const list = board.lists.find((l) => l.id === listId);
    if (!f.due || f.due >= today || card.checked || list?.complete) return false;
  }
  if (fl.gaps && !readyGaps(card.text).length) return false;
  return true;
}

function groupValues(group: FieldGroup, cfg: BoardCfg, seen: string[]): string[] {
  const named = (group === 'owner' ? cfg.people : cfg.options[group]).map((o) => o.name).filter(Boolean);
  return [...named, ...seen.filter((v, i) => v && !named.includes(v) && seen.indexOf(v) === i)];
}

function sortCards(cards: BoardCard[], view: View, cfg: BoardCfg): BoardCard[] {
  if (view.sort === 'manual') return cards;
  const rank = (c: BoardCard) => {
    const f = parseFields(c.text);
    if (view.sort === 'priority') { const i = cfg.options.priority.findIndex((o) => o.name === f.priority); return i < 0 ? Infinity : i; }
    return 0;
  };
  const keyed = cards.map((c, i) => ({ c, i, f: parseFields(c.text), r: rank(c) }));
  keyed.sort((a, b) => {
    let d = 0;
    if (view.sort === 'priority') d = a.r === b.r ? 0 : a.r < b.r ? -1 : 1;
    else if (view.sort === 'due') d = !a.f.due && !b.f.due ? 0 : !a.f.due ? 1 : !b.f.due ? -1 : a.f.due.localeCompare(b.f.due);
    else d = !a.f.updated && !b.f.updated ? 0 : !a.f.updated ? 1 : !b.f.updated ? -1 : b.f.updated.localeCompare(a.f.updated);
    return d || a.i - b.i;
  });
  return keyed.map((k) => k.c);
}

export function applyView(board: BoardJson, cfg: BoardCfg, view: View, today: string, keep?: (card: BoardCard) => boolean): VLane[] {
  const rows: { card: BoardCard; listId: string; f: CardFields }[] = [];
  for (const list of board.lists)
    for (const card of list.cards)
      if (cardMatches(card, list.id, board, cfg, view, today) && (!keep || keep(card))) rows.push({ card, listId: list.id, f: parseFields(card.text) });

  const valueOf = (r: (typeof rows)[number], g: FieldGroup): string => String(r.f[FIELD[g]] ?? '');
  const seenOf = (g: FieldGroup) => rows.map((r) => valueOf(r, g));

  const colDefs: { key: string; title: string; listId: string | null; color: Color | null; test: (r: (typeof rows)[number]) => boolean }[] = [];
  if (view.groupBy === 'status') {
    for (const l of board.lists) colDefs.push({ key: l.id, title: l.title, listId: l.id, color: cfg.listColors[l.title] ?? null, test: (r) => r.listId === l.id });
  } else {
    const g = view.groupBy;
    for (const v of [...groupValues(g, cfg, seenOf(g)), '']) {
      colDefs.push({ key: colKey(g, v), title: v || `No ${LABEL[g]}`, listId: null, color: v ? optColor(cfg, g, v) : null, test: (r) => valueOf(r, g) === v });
    }
  }

  const lanesDefs: { key: string; title: string; test: (r: (typeof rows)[number]) => boolean; always: boolean }[] = [];
  if (!view.swimlane) lanesDefs.push({ key: '', title: '', test: () => true, always: true });
  else {
    const s = view.swimlane;
    if (s === 'status') for (const l of board.lists) lanesDefs.push({ key: l.id, title: l.title, test: (r) => r.listId === l.id, always: false });
    else for (const v of [...groupValues(s, cfg, seenOf(s)), '']) lanesDefs.push({ key: colKey(s, v), title: v || `No ${LABEL[s]}`, test: (r) => valueOf(r, s) === v, always: false });
  }

  const lanes: VLane[] = [];
  for (const ld of lanesDefs) {
    const laneRows = rows.filter(ld.test);
    if (!ld.always && !laneRows.length) continue;
    const cols = colDefs.map((cd): VCol => {
      const cards = sortCards(laneRows.filter(cd.test).map((r) => r.card), view, cfg);
      const points = cards.reduce((n, c) => n + (parseFields(c.text).size ?? 0), 0);
      return { key: cd.key, title: cd.title, listId: cd.listId, color: cd.color, cards, points };
    });
    lanes.push({ key: ld.key, title: ld.title, cols });
  }
  return lanes;
}

export function dropPatch(view: View, col: VCol, lane: VLane): { listId: string | null; set: Partial<Record<FieldKey, string | null>> } {
  const set: Partial<Record<FieldKey, string | null>> = {};
  if (view.groupBy !== 'status') set[FIELD[view.groupBy]] = keyValue(col.key) || null;
  if (view.swimlane && view.swimlane !== 'status') set[FIELD[view.swimlane]] = keyValue(lane.key) || null;
  return { listId: view.groupBy === 'status' ? col.listId : view.swimlane === 'status' ? lane.key : null, set };
}

/** Where a card typed into a column goes: the column's list, else the lane's, else the first list, with each field the column and lane stand for. */
export function addPlacement(board: BoardJson, view: View, col: VCol, lane: VLane, text: string): { listId: string; text: string } | null {
  const patch = dropPatch(view, col, lane);
  const listId = patch.listId ?? board.lists[0]?.id;
  if (!listId) return null;
  return { listId, text: (Object.keys(patch.set) as FieldKey[]).reduce((t, k) => setField(t, k, patch.set[k] ?? null), text) };
}
