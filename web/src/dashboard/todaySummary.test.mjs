import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { TodaySummary } from './TodaySummary.tsx'; export { createElement } from 'react'; export { renderToStaticMarkup } from 'react-dom/server';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', loader: { '.css': 'empty' },
  define: { 'process.env.NODE_ENV': '"production"', 'location.search': '""' },
  // react-dom/server requires node built-ins, which a data: module can only reach through createRequire.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(process.cwd() + '/');" },
});
const { TodaySummary, createElement, renderToStaticMarkup } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const now = new Date(2026, 10, 4, 14).getTime();
const facts = { generatedAt: 1, historySince: null, rows: [], sessions: {}, activeMinutes: {}, tools: [], agents: [] };
// What /api/metrics sends on a quiet day.
const quiet = [{ text: '0 rules added today', value: 0 }, { text: 'No token data from yesterday', value: null }, { text: 'No failed runs today', value: 0 }];

test('a quiet day shows the empty state, not 3 changes', () => {
  const out = renderToStaticMarkup(createElement(TodaySummary, { facts, changes: quiet, pulls: [], now }));
  assert.match(out, /No agent activity yet today/);
  assert.doesNotMatch(out, /rules added/);
});

test('a real change is counted and listed', () => {
  const out = renderToStaticMarkup(createElement(TodaySummary, { facts, changes: [...quiet, { text: '2 failed runs on MAIN-PC', value: 2 }], pulls: [], now }));
  assert.match(out, /<b>1<\/b> change</);
  assert.match(out, /2 failed runs on MAIN-PC/);
});
