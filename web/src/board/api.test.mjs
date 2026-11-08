import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendCard, BoardRefused, leftoverSave, newId, saveBoardEdits } from './api.ts';

let n = 0;
const card = (text) => ({ id: `c${n++}`, text, checked: false });
const list = (title, texts) => ({ id: `l${n++}`, title, complete: false, cards: texts.map(card) });
const board = (lists) => ({ frontmatter: '', lists, archive: null, settings: null, eol: '\n', bom: false });
const texts = (b) => b.lists.map((l) => [l.title, ...l.cards.map((c) => c.text)]);
const json = (status, body) => ({ ok: status < 400, status, json: async () => body });

/** Serves `replies` in order and records every request. */
function stub(replies) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null });
    return replies.shift()();
  };
  return calls;
}

test('edits left on a board are rebased onto its current copy and saved there', async () => {
  const base = board([list('Todo', ['a'])]);
  const mine = structuredClone(base); mine.lists[0].cards.push(card('mine'));
  const theirs = board([list('Todo', ['a', 'theirs'])]);
  const calls = stub([
    () => json(200, { path: 'B.md', version: 'v2', mtime: 1, board: theirs }),
    () => json(200, { path: 'B.md', version: 'v3', mtime: 2, board: theirs }),
  ]);
  await saveBoardEdits('B.md', base, mine);
  assert.equal(calls[1].method, 'PUT');
  assert.equal(calls[1].body.version, 'v2');
  assert.deepEqual(texts(calls[1].body.board), [['Todo', 'a', 'mine', 'theirs']]);
});

test('a save that meets a conflict reads the file again and retries at once', async () => {
  const base = board([list('Todo', ['a'])]);
  const mine = structuredClone(base); mine.lists[0].cards[0].text = 'a2';
  const cur = { path: 'B.md', version: 'v2', mtime: 1, board: board([list('Todo', ['a'])]) };
  const calls = stub([
    () => json(200, cur),
    () => json(409, { current: { ...cur, version: 'v3' } }),
    () => json(200, { ...cur, version: 'v3' }),
    () => json(200, { ...cur, version: 'v4' }),
  ]);
  await saveBoardEdits('B.md', base, mine);
  assert.deepEqual(calls.map((c) => c.method), ['GET', 'PUT', 'GET', 'PUT']);
  assert.deepEqual(texts(calls[3].body.board), [['Todo', 'a2']]);
});

test('a save the server refuses stops at once with its message', async () => {
  const b = board([list('Todo', ['a'])]);
  const calls = stub([() => json(404, { error: 'That board file does not exist.' })]);
  await assert.rejects(saveBoardEdits('Gone.md', b, b), (e) => e instanceof BoardRefused && e.message === 'That board file does not exist.');
  assert.equal(calls.length, 1);
});

test('ids work on a plain http page, where crypto.randomUUID is missing', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
  try {
    const ids = new Set(Array.from({ length: 50 }, () => newId().slice(-8)));
    assert.equal(ids.size, 50, 'the short chart id stays unique');
    for (const id of ids) assert.equal(id.length, 8);
  } finally { Object.defineProperty(globalThis, 'crypto', real); }
});

test('edits made while a save ran, on a board the page left, rebase onto what that save wrote', async () => {
  const base = board([list('Todo', ['a'])]);
  const sent = structuredClone(base); sent.lists[0].cards[0].text = 'a2'; sent.lists[0].cards.push(card('x'));
  const later = structuredClone(sent); later.lists[0].cards[0].text = 'a3'; later.lists[0].cards.push(card('y'));
  // The server parsed the first save afresh, so its ids differ from the page's.
  const wrote = board([list('Todo', ['a2', 'x'])]);
  const s = leftoverSave('saved', { base, board: sent }, later);
  const calls = stub([
    () => json(200, { path: 'B.md', version: 'v2', mtime: 1, board: wrote }),
    () => json(200, { path: 'B.md', version: 'v3', mtime: 2, board: wrote }),
  ]);
  await saveBoardEdits('B.md', s.base, s.board);
  assert.deepEqual(texts(calls[1].body.board), [['Todo', 'a3', 'x', 'y']], 'no second x, and the later text edit is kept');
});

test('what a left board still saves after its running save settles', () => {
  const base = board([list('Todo', ['a'])]), sent = board([list('Todo', ['a', 'b'])]), later = board([list('Todo', ['a', 'b', 'c'])]);
  assert.equal(leftoverSave('saved', { base, board: sent }, null), null, 'nothing new since the save');
  assert.deepEqual(leftoverSave('failed', { base, board: sent }, later), { base, board: later }, 'the later edits hold the failed ones too');
  assert.deepEqual(leftoverSave('failed', { base, board: sent }, null), { base, board: sent });
  assert.equal(leftoverSave('refused', { base, board: sent }, later), null);
});

test('appendCard rejects invalid list positions without writing', async () => {
  for (const index of [-1, 2, 0.5]) {
    const b = board([list('Todo', []), list('Done', [])]);
    const calls = stub([() => json(200, { path: 'B.md', version: 'v1', board: b })]);
    await assert.rejects(appendCard('B.md', 'new', index), /list/i);
    assert.equal(calls.length, 1);
  }
});

test('appendCard follows its selected list through a conflict reorder', async () => {
  const first = board([list('Todo', []), list('Done', [])]);
  const current = { path: 'B.md', version: 'v2', board: board([list('Done', []), list('Todo', [])]) };
  const calls = stub([
    () => json(200, { path: 'B.md', version: 'v1', board: first }),
    () => json(409, { current }),
    () => json(200, current),
  ]);
  await appendCard('B.md', 'new');
  assert.deepEqual(texts(calls[2].body.board), [['Done'], ['Todo', 'new']]);
});

test('appendCard refuses a selected list removed during a conflict', async () => {
  const current = { path: 'B.md', version: 'v2', board: board([list('Done', [])]) };
  const calls = stub([
    () => json(200, { path: 'B.md', version: 'v1', board: board([list('Todo', []), list('Done', [])]) }),
    () => json(409, { current }),
  ]);
  await assert.rejects(appendCard('B.md', 'new'), /list/i);
  assert.equal(calls.length, 2);
});

test('appendCard refuses duplicate-title targets reordered during a conflict', async () => {
  const current = { path: 'B.md', version: 'v2', board: board([list('Next', ['B']), list('Next', ['A'])]) };
  const calls = stub([
    () => json(200, { path: 'B.md', version: 'v1', board: board([list('Next', ['A']), list('Next', ['B'])]) }),
    () => json(409, { current }),
    () => json(200, current),
  ]);
  await assert.rejects(appendCard('B.md', 'new', 1), /list/i);
  assert.equal(calls.length, 2, 'an ambiguous target must not cause a second PUT');
});

test('appendCard refuses an ambiguous duplicate-title deletion', async () => {
  const current = { path: 'B.md', version: 'v2', board: board([list('Todo', ['second'])]) };
  const calls = stub([
    () => json(200, { path: 'B.md', version: 'v1', board: board([list('Todo', ['first']), list('Todo', ['second'])]) }),
    () => json(409, { current }),
  ]);
  await assert.rejects(appendCard('B.md', 'new'), /list/i);
  assert.equal(calls.length, 2);
});
