import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { shellGeometry, BP_PHONE } from './layout.tsx';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { shellGeometry, BP_PHONE } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const layout = { nav: 216, list: 300, panel: 300, navOpen: true, listOpen: true, navPinned: true, navCollapsed: false };

test('phone width gives the center the whole screen: no menu column, no splitters, the panel is a full-width sheet', () => {
  for (const follow of [false, true]) {
    const g = shellGeometry(layout, 440, true, false, follow);
    assert.deepEqual([g.navW, g.navRail, g.showNavSplitter, g.showPanelSplitter, g.panelOverlay, g.panelW, g.follow], [0, false, false, false, true, 440, false]);
  }
  assert.notEqual(shellGeometry(layout, BP_PHONE, false, false).navW, 0, 'at the breakpoint the desktop layout returns');
});
