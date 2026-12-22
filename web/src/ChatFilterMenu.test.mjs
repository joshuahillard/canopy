import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { filterCount, filterTagChoices, filterByLogin, fromHere, loginChoices, NO_FILTER } from './ChatFilterMenu.tsx';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { filterCount, filterTagChoices, filterByLogin, fromHere, loginChoices, NO_FILTER } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('filterTagChoices keeps a saved tag that no chat has anymore', () => {
  assert.deepEqual(filterTagChoices([{ tag: 'api', count: 2 }], ['api', 'stale']), [
    { tag: 'api', count: 2 },
    { tag: 'stale', count: 0 },
  ]);
});

test('filterCount includes stages, tags and non-default show', () => {
  assert.equal(filterCount(NO_FILTER), 0);
  assert.equal(filterCount({ ...NO_FILTER, stages: ['working', 'idle'] }), 2);
  assert.equal(filterCount({ ...NO_FILTER, tags: ['api'] }), 1);
  assert.equal(filterCount({ ...NO_FILTER, show: 'both', tags: ['a', 'b'], stages: ['ended'] }), 4);
  assert.equal(filterCount({ ...NO_FILTER, logins: ['work'] }), 1);
});

const tagOf = (r) => (r.account === undefined ? null : r.account === null || r.account === 'a1' ? 'work' : 'account-2');
const rows = [{ k: 1, account: null }, { k: 2, account: 'a2' }, { k: 3, account: 'a1' }, { k: 4 }];

test('loginChoices counts each login tag and skips chats with no tag', () => {
  assert.deepEqual(loginChoices(tagOf, rows), [{ tag: 'work', count: 2 }, { tag: 'account-2', count: 1 }]);
});

test('filterByLogin keeps only chats with a chosen login tag, and everything when none is chosen', () => {
  assert.deepEqual(filterByLogin(rows, ['account-2'], tagOf).map((r) => r.k), [2]);
  assert.deepEqual(filterByLogin(rows, ['work', 'account-2'], tagOf).map((r) => r.k), [1, 2, 3]);
  assert.equal(filterByLogin(rows, [], tagOf), rows);
});

test('the three menus render through BodyPortal and ProjectRow buttons are kit IconButtons', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.match(src('./ChatFilterMenu.tsx'), /<BodyPortal>/);
  const menus = src('./sidebarMenus.tsx');
  assert.equal(menus.match(/<BodyPortal>/g).length, 1);
  const row = src('./projects/ProjectRow.tsx');
  assert.match(row, /<BodyPortal>/);
  for (const c of ['aw-proj-more', 'aw-proj-add']) assert.match(row, new RegExp(`<IconButton[^\n]*${c}`));
});

test('Recents lists Canopy chats; terminal, job and cloud chats need Everywhere, a pin, or being open', () => {
  const keep = (k) => k === 'open' || k === 'pinned';
  assert.equal(fromHere({ key: 'c', live: { id: 'x' } }, NO_FILTER, keep), true);
  assert.equal(fromHere({ key: 'term' }, NO_FILTER, keep), false);
  assert.equal(fromHere({ key: 'open' }, NO_FILTER, keep), true);
  assert.equal(fromHere({ key: 'pinned' }, NO_FILTER, keep), true);
  assert.equal(fromHere({ key: 'term' }, { ...NO_FILTER, everywhere: true }, keep), true);
  assert.equal(filterCount({ ...NO_FILTER, everywhere: true }), 1);
});
