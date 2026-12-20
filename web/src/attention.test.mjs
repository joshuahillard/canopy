import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { countWaiting, seasonsNeedLook } from './attention.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { countWaiting, seasonsNeedLook } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const row = (key, extra = {}) => ({ key, status: 'waiting', headless: false, archived: false, ...extra });

test('countWaiting counts waiting chats and skips script runs, archived and deleted chats', () => {
  const rows = [row('a'), row('b', { headless: true }), row('c', { archived: true }), row('d'), row('e', { status: 'working' })];
  assert.equal(countWaiting(rows, {}, { d: true }), 1);
  assert.equal(countWaiting(rows, { a: true }, { d: true }), 0);
});

test('seasonsNeedLook is true when any last run status is failed or attention', () => {
  assert.equal(seasonsNeedLook([]), false);
  assert.equal(seasonsNeedLook([{ lastRun: null }, { lastRun: { status: 'done' } }, { lastRun: { status: 'waiting' } }]), false);
  assert.equal(seasonsNeedLook([{ lastRun: { status: 'failed' } }]), true);
  assert.equal(seasonsNeedLook([{ lastRun: { status: 'attention' } }]), true);
});
