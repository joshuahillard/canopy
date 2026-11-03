import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asAge, filterByAge } from './listFilter.ts';

const now = new Date(2026, 10, 2, 15).getTime();
const h = 3600000;
const rows = [{ k: 'a', last: now - h }, { k: 'b', last: now - 30 * h }, { k: 'c', last: now - 5 * 24 * h }, { k: 'd', last: now - 40 * 24 * h }];

test('default is 7 days and unknown values fall back', () => {
  assert.equal(asAge(null), '7d');
  assert.equal(asAge('bogus'), '7d');
  assert.equal(asAge('all'), 'all');
});
test('windows hide older chats and count them', () => {
  assert.deepEqual(filterByAge(rows, 'today', now, () => false).shown.map((r) => r.k), ['a']);
  assert.deepEqual(filterByAge(rows, '3d', now, () => false).shown.map((r) => r.k), ['a', 'b']);
  const w = filterByAge(rows, '7d', now, () => false);
  assert.equal(w.shown.length, 3);
  assert.equal(w.hidden, 1);
  assert.equal(filterByAge(rows, 'all', now, () => false).hidden, 0);
});
test('kept rows always show', () => {
  const r = filterByAge(rows, 'today', now, (x) => x.k === 'd');
  assert.deepEqual(r.shown.map((x) => x.k), ['a', 'd']);
  assert.equal(r.hidden, 2);
});

test('search keeps only matching rows, pinned or not, and an empty query keeps all', async () => {
  const { filterByQuery } = await import('./listFilter.ts');
  const list = [{ t: 'Fix login', pinned: true }, { t: 'Release notes' }, { t: 'Duck' }];
  const text = (r) => r.t;
  assert.deepEqual(filterByQuery(list, 'zzz', text), []);
  assert.deepEqual(filterByQuery(list, '  ZZZ ', text), []);
  assert.deepEqual(filterByQuery(list, 'rel', text).map(text), ['Release notes']);
  assert.equal(filterByQuery(list, '   ', text).length, 3);
});
