import type { BoardCard, BoardJson } from './api';
import { cardLabel } from './cardText';
import { moveCollapsed } from './boardCfg';
import type { DropTarget } from './Column';

export type Drag = { kind: 'card'; cardId: string; fromList: string } | { kind: 'column'; listId: string };
export type ColDrop = { listId: string; side: 'before' | 'after' };

export const contentKey = (b: BoardJson) => JSON.stringify([b.archive, b.settings, b.lists.map((l) => [l.title, l.complete, l.cards.map((c) => [c.text, c.checked])])]);
/** A card's name for announcements: its shown title or link label, never raw markdown. */
export const nameOf = (c?: BoardCard) => (c && cardLabel(c.text)) || 'card';
export const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const folderOf = (cwd: string | null) => cwd?.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? null;

export function moveCard(board: BoardJson, cardId: string, to: DropTarget): BoardJson {
  const from = board.lists.find((l) => l.cards.some((c) => c.id === cardId));
  const card = from?.cards.find((c) => c.id === cardId);
  if (!from || !card) return board;
  let index = to.index;
  if (from.id === to.listId && from.cards.indexOf(card) < index) index -= 1;
  const lists = board.lists.map((l) => {
    const cards = l.id === from.id ? l.cards.filter((c) => c.id !== cardId) : [...l.cards];
    if (l.id === to.listId) cards.splice(Math.max(0, Math.min(index, cards.length)), 0, from.id === to.listId ? card : { ...card, checked: l.complete });
    return { ...l, cards };
  });
  return { ...board, lists };
}

export function moveList(board: BoardJson, listId: string, drop: ColDrop): BoardJson {
  const from = board.lists.findIndex((l) => l.id === listId);
  let at = board.lists.findIndex((l) => l.id === drop.listId);
  if (from < 0 || at < 0 || listId === drop.listId) return board;
  if (drop.side === 'after') at += 1;
  if (from < at) at -= 1;
  const lists = [...board.lists];
  const [l] = lists.splice(from, 1);
  lists.splice(at, 0, l);
  return { ...board, lists, settings: moveCollapsed(board.settings, board.lists, lists) };
}
