// Board API client, per the night-lane contract (server/board.mjs).
import { mergeBoards } from './merge.ts';

export interface BoardCard { id: string; text: string; checked: boolean }
export interface BoardList { id: string; title: string; complete: boolean; cards: BoardCard[]; extra?: string[]; extraAt?: (number | null)[] }
export interface BoardJson {
  frontmatter: string;
  preamble?: string[];
  lists: BoardList[];
  archive: string | null;
  settings: string | null;
  eol: '\r\n' | '\n';
  bom: boolean;
}
export interface BoardFile { path: string; version: string; mtime: number; board: BoardJson }
export interface BoardSummary { path: string; title: string; lists: number; cards: number; mtime: number }

export class BoardConflict extends Error {
  current: BoardFile;
  constructor(current: BoardFile) { super('Board changed in Obsidian'); this.current = current; }
}

const JSON_HEADERS = { 'content-type': 'application/json' };

/** A request the server refused (4xx): sending it again cannot succeed. */
export class BoardRefused extends Error {}

async function fail(r: Response): Promise<never> {
  const body = await r.json().catch(() => ({}));
  const msg = body.error ?? `Request failed (${r.status})`;
  throw r.status >= 400 && r.status < 500 ? new BoardRefused(msg) : new Error(msg);
}

export async function listBoards(): Promise<BoardSummary[]> {
  const r = await fetch('/api/boards');
  if (!r.ok) return fail(r);
  return (await r.json()).boards ?? [];
}

export async function createBoard(title: string, lists?: string[]): Promise<BoardFile> {
  const r = await fetch('/api/boards', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ title, lists }) });
  if (!r.ok) return fail(r);
  return r.json();
}

export async function getBoardFile(path: string, signal?: AbortSignal): Promise<BoardFile> {
  const r = await fetch(`/api/boards/file?path=${encodeURIComponent(path)}`, { signal });
  if (!r.ok) return fail(r);
  return r.json();
}

export async function putBoardFile(path: string, version: string, board: BoardJson): Promise<BoardFile> {
  const r = await fetch(`/api/boards/file?path=${encodeURIComponent(path)}`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ version, board }) });
  if (r.status === 409) {
    const body = await r.json().catch(() => ({}));
    if (body.current) throw new BoardConflict(body.current);
  }
  if (!r.ok) return fail(r);
  return r.json();
}

/** Saves edits left on a board the page moved away from, rebased onto the file's current copy.
 * A conflict retries at once; other failures retry after a pause, up to three tries. */
export async function saveBoardEdits(path: string, base: BoardJson, board: BoardJson): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      const cur = await getBoardFile(path);
      await putBoardFile(path, cur.version, mergeBoards(base, board, cur.board).board);
      return;
    } catch (e) {
      if (attempt >= 3 || e instanceof BoardRefused) throw e;
      if (!(e instanceof BoardConflict)) await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

/** What a page that left a board still has to save once the save it had running there settles. `sent` is that save,
 * `later` the edits made after it started. Once the server holds `sent`, only the later edits remain, measured from it. */
export function leftoverSave(outcome: 'saved' | 'failed' | 'refused', sent: { base: BoardJson; board: BoardJson }, later: BoardJson | null): { base: BoardJson; board: BoardJson } | null {
  if (outcome === 'refused') return null;
  if (outcome === 'saved') return later && { base: sent.board, board: later };
  return { base: sent.base, board: later ?? sent.board };
}

export const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** Title from the frontmatter, else the file name. */
export function boardTitle(path: string, frontmatter: string): string {
  const m = /^title:\s*(.+?)\s*$/m.exec(frontmatter);
  const t = m?.[1].replace(/^["']|["']$/g, '');
  return t || path.split('/').pop()!.replace(/\.md$/i, '');
}

/** Append a card to a list of a board file, retrying once when Obsidian wrote in between. */
export async function appendCard(path: string, text: string, listIndex = 0): Promise<BoardFile> {
  let file = await getBoardFile(path);
  if (!file.board.lists.length) throw new Error('This board has no lists.');
  if (!Number.isInteger(listIndex) || listIndex < 0 || listIndex >= file.board.lists.length) throw new Error('That list does not exist.');
  const title = file.board.lists[listIndex].title;
  const unique = file.board.lists.filter((l) => l.title === title).length === 1;
  for (let attempt = 0; ; attempt++) {
    const lists = file.board.lists.map((l, i) => (i === listIndex ? { ...l, cards: [...l.cards, { id: newId(), text, checked: l.complete }] } : l));
    try {
      return await putBoardFile(path, file.version, { ...file.board, lists });
    } catch (e) {
      if (e instanceof BoardConflict && attempt === 0) {
        file = e.current;
        const matches = file.board.lists.filter((l) => l.title === title);
        if (!unique || matches.length !== 1) throw new Error('That list changed. Reload the board.');
        listIndex = file.board.lists.indexOf(matches[0]);
        continue;
      }
      throw e;
    }
  }
}

/** Adds a card to the first list of the default board (else the first board, else a new Canopy Board) and says where it went. */
export async function addToDefaultBoard(text: string, defaultBoard: string | null | undefined): Promise<{ path: string; title: string }> {
  const boards = await listBoards();
  let target = boards.find((b) => b.path === defaultBoard) ?? boards[0];
  if (!target) { const f = await createBoard('Canopy Board'); target = { path: f.path, title: 'Canopy Board', lists: f.board.lists.length, cards: 0, mtime: f.mtime }; }
  await appendCard(target.path, text, 0);
  return { path: target.path, title: target.title };
}
