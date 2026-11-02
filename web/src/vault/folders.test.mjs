import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tagSameNames } from './folders.ts';

test('only rows whose name repeats across files get their path', () => {
  const rows = [
    { path: 'Home/Board.md', title: 'Board' },
    { path: 'Work/Board.md', title: 'Board' },
    { path: 'Home/Other.md', title: 'Other' },
  ];
  const out = tagSameNames(rows, (r) => r.title, (r, where) => ({ ...r, title: `${r.title} (${where})` }));
  assert.deepEqual(out.map((r) => r.title), ['Board (Home/Board)', 'Board (Work/Board)', 'Other']);
});

test('two rows from the same file keep their name', () => {
  const rows = [{ path: 'A.md', board: 'A' }, { path: 'A.md', board: 'A' }];
  assert.deepEqual(tagSameNames(rows, (r) => r.board, (r) => ({ ...r, board: 'tagged' })), rows);
});
