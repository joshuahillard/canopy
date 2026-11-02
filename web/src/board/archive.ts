import { newId, type BoardJson } from './api.ts';

export interface ArchivedCard { index: number; text: string; checked: boolean }

const CARD = /^- \[([ xX])\] ?(.*)$/;

/** Archive items with the archive line range each one covers, parsed like server parseBoard. */
function items(archive: string) {
  const lines = archive.split('\n');
  const out: (ArchivedCard & { start: number; end: number })[] = [];
  let cur: (typeof out)[number] | null = null;
  lines.forEach((line, i) => {
    const m = CARD.exec(line);
    if (m) {
      cur = { index: out.length, text: m[2], checked: m[1] !== ' ', start: i, end: i + 1 };
      out.push(cur);
    } else if (line.trim() === '') {
      const next = lines.slice(i + 1).find((x) => x.trim() !== '');
      if (cur && next && /^\s/.test(next)) cur.text += '\n';
      else cur = null;
    } else if (cur && /^\s/.test(line)) {
      cur.text += '\n' + line.replace(/^( {1,4}|\t)/, '');
      cur.end = i + 1;
    } else cur = null;
  });
  return { lines, out };
}

export const archivedCards = (board: BoardJson): ArchivedCard[] =>
  board.archive == null ? [] : items(board.archive).out.map(({ index, text, checked }) => ({ index, text, checked }));

// Obsidian Kanban archives a card as it is, so an open card stays unchecked.
type Item = { text: string; checked: boolean };
const itemText = ({ text, checked }: Item) => text.split('\n').map((l, i) => (i === 0 ? `- [${checked ? 'x' : ' '}] ${l}` : l ? `    ${l}` : '')).join('\n');

export function appendArchive(archive: string | null, cards: Item[]): string | null {
  if (!cards.length) return archive;
  const add = cards.map(itemText).join('\n');
  if (archive == null) return `***\n\n## Archive\n\n${add}`;
  return archive + (archive.trimEnd().endsWith('## Archive') ? '\n\n' : '\n') + add;
}

/** Archive with one item removed per text, other lines untouched. */
export function removeArchived(archive: string | null, texts: string[]): string | null {
  if (archive == null) return archive;
  const { lines, out } = items(archive);
  const left = [...texts];
  for (const it of out.reverse()) {
    const k = left.indexOf(it.text);
    if (k >= 0) left.splice(k, 1), lines.splice(it.start, it.end - it.start);
  }
  return left.length === texts.length ? archive : lines.join('\n').replace(/\n+$/, '');
}

export function archiveCards(board: BoardJson, cardIds: string[]): BoardJson {
  const ids = new Set(cardIds);
  const moved = board.lists.flatMap((l) => l.cards.filter((c) => ids.has(c.id)).map(({ text, checked }) => ({ text, checked })));
  return {
    ...board,
    lists: board.lists.map((l) => ({ ...l, cards: l.cards.filter((c) => !ids.has(c.id)) })),
    archive: appendArchive(board.archive, moved),
  };
}

export function restoreArchived(board: BoardJson, index: number, listId: string): BoardJson {
  if (board.archive == null || !board.lists.some((l) => l.id === listId)) return board;
  const { lines, out } = items(board.archive);
  const item = out[index];
  if (!item) return board;
  lines.splice(item.start, item.end - item.start);
  return {
    ...board,
    archive: lines.join('\n').replace(/\n+$/, ''),
    lists: board.lists.map((l) => (l.id === listId ? { ...l, cards: [...l.cards, { id: newId(), text: item.text, checked: item.checked }] } : l)),
  };
}
