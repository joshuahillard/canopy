import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { blockStep } from './BlockGraph.tsx';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic',
});
const { blockStep } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

test('compact grid fills the row width at any size with square cells', () => {
  for (const w of [1112, 1657, 2128, 3000]) {
    const g = blockStep(w, 53, true);
    assert.ok(Math.abs(g.gridW - w) < 0.01, `${w} -> ${g.gridW}`);
    assert.equal(g.cell, g.step - g.gap);
  }
});

test('full grid keeps whole-pixel cells capped at 14', () => {
  const g = blockStep(2128, 53, false);
  assert.equal(g.step, 16);
  assert.ok(g.gridW <= 2128);
});
