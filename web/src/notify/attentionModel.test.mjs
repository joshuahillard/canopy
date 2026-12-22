import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { needsYou, attentionCount } from './attentionModel.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
});
const { needsYou, attentionCount } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const item = (dedupeKey, urgency) => ({ dedupeKey, urgency, title: dedupeKey });
const items = [item('a', 'now'), item('b', 'today'), item('c', 'fyi'), item('d', 'now')];

test('the badge count is exactly the rows the Inbox default view lists', () => {
  const shown = needsYou(items);
  assert.deepEqual(shown.map((i) => i.dedupeKey), ['a', 'b', 'd']);
  assert.equal(attentionCount({ items }), shown.length);
});

test('an item done on the page leaves the default list and the count together', () => {
  assert.equal(needsYou(items, ['a']).length, 2);
  assert.equal(attentionCount({ items: items.filter((i) => i.dedupeKey !== 'a') }), 2);
});

test('no list yet counts nothing, and FYI-only counts nothing', () => {
  assert.equal(attentionCount(null), 0);
  assert.equal(attentionCount({ items: [item('x', 'fyi')] }), 0);
});
