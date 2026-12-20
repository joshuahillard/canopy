import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { ToolTable } from './ToolCharts.tsx'; export { createElement } from 'react'; export { renderToStaticMarkup } from 'react-dom/server';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(process.cwd() + '/');" },
  define: { 'process.env.NODE_ENV': '"production"', 'location.search': '""' },
  loader: { '.css': 'empty' },
});
const { ToolTable, createElement, renderToStaticMarkup } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('donut slices are shares of every call, not of the listed tools', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ name: `T${i}`, calls: 1, errors: 0 }));
  const out = renderToStaticMarkup(createElement(ToolTable, { rows, total: 11 }));
  const legend = [...out.matchAll(/data-row="([^"]+)"[^]*?<b class="dg-num">([^<]+)<\/b>/g)].map((m) => [m[1], m[2]]);
  assert.ok(legend.length > 0);
  for (const [key, text] of legend) if (key !== 'Other') assert.match(text, /· 9%$/, key);
  assert.match(Object.fromEntries(legend).Other, /^6 · 55%$/, 'tools past the list and past the ring fold into Other');
  assert.doesNotMatch(out, /<ol|dt-tool-head/, 'the legend is the only list; no second table repeats it');
});

test('tools with errors get one line under the ring', () => {
  const rows = [{ name: 'Bash', calls: 10, errors: 5 }, { name: 'Read', calls: 10, errors: 0 }];
  const out = renderToStaticMarkup(createElement(ToolTable, { rows, total: 20 }));
  assert.match(out, /Errors: Bash 50% errors/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(ToolTable, { rows: [rows[1]], total: 10 })), /Errors:/);
});
