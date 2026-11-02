// Board API client, per the night-lane contract (server/board.mjs).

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

async function fail(r: Response): Promise<never> {
  const body = await r.json().catch(() => ({}));
  throw new Error(body.error ?? `Request failed (${r.status})`);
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
  for (let attempt = 0; ; attempt++) {
    const lists = file.board.lists.map((l, i) => (i === listIndex ? { ...l, cards: [...l.cards, { id: newId(), text, checked: l.complete }] } : l));
    if (!lists.length) throw new Error('This board has no lists.');
    try {
      return await putBoardFile(path, file.version, { ...file.board, lists });
    } catch (e) {
      if (e instanceof BoardConflict && attempt === 0) { file = e.current; continue; }
      throw e;
    }
  }
}
