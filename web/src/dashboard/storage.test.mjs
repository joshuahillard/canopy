import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

// storage.ts uses extensionless imports, so bundle it the way the app build does.
const bundle = await build({
  stdin: { contents: "export { PRESETS, normalize, loadSaved, loadLayout, STORAGE_KEY } from './storage.ts'; export { WIDGET_IDS } from './types.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'neutral',
});
const { PRESETS, normalize, loadSaved, loadLayout, STORAGE_KEY, WIDGET_IDS } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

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
  assert.equal(normalize(null)[0].id, 'productivity');
});

test('normalize keeps tall only when true', () => {
  const items = normalize({ items: [{ id: 'folders', tall: true }, { id: 'tools', tall: 'yes' }] });
  assert.equal(items[0].tall, true);
  assert.equal(items[1].tall, undefined);
});

test('a saved layout named like a preset is kept under a new name and stays active', () => {
  const store = new Map([['canopy.dashboard.layouts.v1', JSON.stringify({ active: 'Everything', saved: { Everything: [{ id: 'models', size: 3 }] } })]]);
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const got = loadSaved();
  assert.equal(got.active, 'Everything (mine)');
  assert.equal(got.saved['Everything (mine)'][0].size, 3);
  delete globalThis.localStorage;
});

test('a stored copy of the old eight-tile Overview loads as the one-screen Overview; a custom layout stays', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const old = ['costToday', 'tokensToday', 'liveStrip', 'usageGraph', 'costByDay', 'models', 'recent', 'today'];
  const items = [...old.map(id => ({ id })), ...WIDGET_IDS.filter(id => !old.includes(id)).map(id => ({ id, hidden: true }))];
  store.set(STORAGE_KEY, JSON.stringify({ version: 1, items }));
  assert.deepEqual(loadLayout().filter(d => !d.hidden).map(d => d.id), PRESETS.Overview().filter(d => !d.hidden).map(d => d.id));
  const custom = [items[1], items[0], ...items.slice(2)];
  store.set(STORAGE_KEY, JSON.stringify({ version: 1, items: custom }));
  assert.equal(loadLayout().filter(d => !d.hidden).length, 8);
  delete globalThis.localStorage;
});
