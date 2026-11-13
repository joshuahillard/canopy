import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { filterCount, filterTagChoices, NO_FILTER } from './ChatFilterMenu.tsx';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { filterCount, filterTagChoices, NO_FILTER } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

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
});

test('the three menus render through BodyPortal and ProjectRow buttons are kit IconButtons', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.match(src('./ChatFilterMenu.tsx'), /<BodyPortal>/);
  const menus = src('./sidebarMenus.tsx');
  assert.equal(menus.match(/<BodyPortal>/g).length, 2);
  const row = src('./projects/ProjectRow.tsx');
  assert.match(row, /<BodyPortal>/);
  for (const c of ['aw-proj-chev', 'aw-proj-more', 'aw-proj-add']) assert.match(row, new RegExp(`<IconButton[^\n]*${c}`));
});
