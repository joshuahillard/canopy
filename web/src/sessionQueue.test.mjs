import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const store = new Map();
let full = false;
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => { if (full) throw new Error('QuotaExceededError'); store.set(k, String(v)); },
  removeItem: (k) => store.delete(k),
};
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('./sessionQueue.ts', import.meta.url))],
  bundle: true, write: false, format: 'esm', platform: 'browser',
});
const { readQueues, saveQueue, QUEUES_KEY } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('a corrupt saved queue is ignored', () => {
  for (const bad of ['"x"', '5', '[]', 'null', '{oops']) {
    store.set(QUEUES_KEY, bad);
    assert.deepEqual(readQueues(), {});
    saveQueue('a', [{ text: 'hi', attachments: [] }]);
    assert.deepEqual(JSON.parse(store.get(QUEUES_KEY)), { a: [{ text: 'hi', attachments: [] }] });
  }
});

test('a full storage does not break saving', () => {
  full = true;
  try { assert.doesNotThrow(() => saveQueue('a', [{ text: 'hi', attachments: [] }])); } finally { full = false; }
});
