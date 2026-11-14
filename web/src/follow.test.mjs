import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { viewportWidth, shellGeometry, followReenters, FOLLOW_CHAT, NAV_RAIL, useFollowWorkers } from './layout.tsx';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { viewportWidth, shellGeometry, followReenters, FOLLOW_CHAT, NAV_RAIL } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const layout = { nav: 216, list: 300, panel: 300, navOpen: true, listOpen: true, navPinned: true, navCollapsed: false };

test('Follow workers folds the menu and list and gives the tree all but a narrow chat', () => {
  const g = shellGeometry(layout, 1920, true, false, true);
  assert.equal(g.follow, true);
  assert.equal(g.navW, NAV_RAIL);
  assert.equal(g.listW, 0);
  assert.equal(g.panelOverlay, false);
  assert.equal(g.panelW, 1920 - NAV_RAIL - FOLLOW_CHAT);
  assert.equal(g.showPanelSplitter || g.showListSplitter || g.showNavSplitter, false);
});

test('Follow workers is ignored below the chat list breakpoint and when off', () => {
  assert.equal(shellGeometry(layout, 800, true, false, true).follow, false);
  const off = shellGeometry(layout, 1920, true, false);
  assert.equal(off.follow, false);
  assert.equal(off.listW, 0);
  assert.equal(off.navW, 216);
});

test('after leaving by hand, Follow workers returns only for a new worker', () => {
  assert.equal(followReenters(null, ['a']), true);
  assert.equal(followReenters(null, []), false);
  assert.equal(followReenters(['a', 'b'], ['a', 'b']), false);
  assert.equal(followReenters(['a', 'b'], ['b']), false);
  assert.equal(followReenters(['a'], ['a', 'c']), true);
  assert.equal(followReenters([], ['a']), true);
});

test('useFollowWorkers reacts when follow turns on while workers are running', () => {
  assert.match(readFileSync(fileURLToPath(new URL('./layout.tsx', import.meta.url)), 'utf8'), /\[enabled, runningKey, leftWith\]/);
});

test('follow workers resolve the hook session for live tabs before counting workers', () => {
  const main = readFileSync(fileURLToPath(new URL('./main.tsx', import.meta.url)), 'utf8');
  assert.match(main, /resolveStatusSession\(state, lives, row, chatKey\)/);
  assert.match(main, /workingWorkerIds\(session, clock\)/);
});

test('viewportWidth converts window px to CSS px under page zoom', () => {
  assert.equal(viewportWidth(1712, 1.125), 1521);
  assert.equal(viewportWidth(2560, 1.125), 2275);
  assert.equal(viewportWidth(1712, 1), 1712);
  // Rounding up would make the columns 0.2 px wider than the window, so the panel overflowed.
  for (const [w, z] of [[1712, 1.125], [2560, 1.125], [1712, 1.25]]) assert.ok(viewportWidth(w, z) <= w / z);
  const g = shellGeometry(layout, 1521, true, false, true);
  assert.equal(g.navW + g.panelW + FOLLOW_CHAT, 1521);
});
