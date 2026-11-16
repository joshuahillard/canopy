import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('./UsageMeter.tsx', import.meta.url))],
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { meterTriggerWin, meterWinsAllNull } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const wins = [
  { name: '5h', used: null, left: null, reset: '', clock: '' },
  { name: 'Weekly', used: 40, left: 60, reset: '1h', clock: '3:00 PM' },
];

test('meter trigger uses the first window that reports a limit', () => {
  assert.equal(meterTriggerWin(wins)?.left, 60);
});

test('all-null windows skip empty cards', () => {
  assert.equal(meterWinsAllNull(wins), false);
  assert.equal(meterWinsAllNull(wins.map((w) => ({ ...w, left: null }))), true);
});
