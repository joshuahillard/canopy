import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { Donut } from './Donut.tsx'; export { createElement } from 'react'; export { renderToStaticMarkup } from 'react-dom/server';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic',
  // react-dom/server requires node built-ins, which a data: module can only reach through createRequire.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(process.cwd() + '/');" },
  define: { 'process.env.NODE_ENV': '"production"' },
});
const { Donut, createElement, renderToStaticMarkup } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const html = (rows) => renderToStaticMarkup(createElement(Donut, { rows, format: (v) => `$${v.toFixed(2)}`, totalLabel: 'by project' }));

test('a subscription group at $0 stays in the legend as subscription', () => {
  const out = html([{ key: 'a', label: 'Canopy', value: 3, color: 'red' }, { key: 'b', label: 'Codex work', value: 0, color: 'blue', note: 'subscription' }]);
  assert.match(out, /Codex work/);
  assert.match(out, /subscription/);
});

test('only subscription groups: a legend, not an Empty ring', () => {
  const out = html([{ key: 'b', label: 'Codex work', value: 0, color: 'blue', note: 'subscription' }]);
  assert.match(out, /Codex work/);
  assert.doesNotMatch(out, /Empty/);
});
