import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

// storage.ts uses extensionless imports, so bundle it the way the app build does.
const bundle = await build({
  stdin: { contents: "export { PRESETS, normalize } from './storage.ts'; export { WIDGET_IDS } from './types.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'neutral',
});
const { PRESETS, normalize, WIDGET_IDS } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('every preset lists each widget once', () => {
  for (const [name, make] of Object.entries(PRESETS)) {
    const ids = make().map(i => i.id);
    assert.equal(new Set(ids).size, WIDGET_IDS.length, name);
  }
});

test('normalize keeps saved order, drops unknown ids and bad ranges, appends new widgets', () => {
  const items = normalize({ items: [
    { id: 'models', size: 3, range: 'year' },
    { id: 'bogus', size: 1 },
    { id: 'costByDay', range: 'year' },
    { id: 'models', size: 1 },
  ] });
  assert.equal(items[0].id, 'models');
  assert.equal(items[0].size, 3);
  assert.equal(items[0].range, 'year');
  assert.equal(items[1].id, 'costByDay');
  assert.equal(items[1].range, 'days30', 'year is not offered for cost per day');
  assert.equal(items.length, WIDGET_IDS.length);
});

test('normalize falls back to the default layout on junk', () => {
  assert.equal(normalize('nope').length, WIDGET_IDS.length);
  assert.equal(normalize(null)[0].id, 'agentsWorking');
});

test('normalize keeps tall only when true', () => {
  const items = normalize({ items: [{ id: 'folders', tall: true }, { id: 'tools', tall: 'yes' }] });
  assert.equal(items[0].tall, true);
  assert.equal(items[1].tall, undefined);
});
