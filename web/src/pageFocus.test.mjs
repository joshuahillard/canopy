import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { shellGeometry, pageLayout, LIMITS, NAV_RAIL } from './layout.tsx';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { shellGeometry, pageLayout, LIMITS, NAV_RAIL } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const saved = { nav: 260, list: 420, panel: 300, navOpen: true, listOpen: true, navPinned: true, navCollapsed: false };

const saved2 = { ...saved, navPinned: false };

test('a page open keeps the one column as saved: it does not fold to the rail', () => {
  const l = pageLayout(saved, true);
  const g = shellGeometry(l, 2560, false, false);
  assert.equal(g.listW, 0);
  assert.equal(g.showListSplitter, false);
  assert.equal(g.navRail, false);
  assert.equal(g.navW, 260);
});

test('back on a chat the saved layout is untouched', () => {
  const before = JSON.stringify(saved);
  pageLayout(saved, true);
  assert.equal(JSON.stringify(saved), before);
  assert.equal(pageLayout(saved, false), saved);
  const g = shellGeometry(pageLayout(saved, false), 2560, false, false);
  assert.equal(g.navW, 260);
  assert.equal(g.navRail, false);
});

test('a hand change during the visit wins for that visit', () => {
  const l = pageLayout(saved, true, { navCollapsed: true });
  const g = shellGeometry(l, 2560, false, false);
  assert.equal(g.navRail, true);
  assert.equal(g.navW, NAV_RAIL);
  assert.equal(shellGeometry(pageLayout(saved2, true), 1100, false, false).navRail, false);
});
