import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { shellGeometry } from './layout.tsx';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { shellGeometry } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const script = /<script>([\s\S]*?)<\/script>/.exec(html)[1];

/** Runs the index.html head script and returns the boot columns it sets. */
function bootColumns(width, store, search = '') {
  const props = {};
  const root = { dataset: {}, classList: { add() {} }, style: { setProperty: (k, v) => { props[k] = v; } } };
  vm.runInNewContext(script, {
    document: { documentElement: root },
    localStorage: { getItem: (k) => store[k] ?? null },
    matchMedia: () => ({ matches: false }),
    innerWidth: width,
    location: { search },
    URLSearchParams,
    JSON, Math, String, isFinite,
  });
  return props['--aw-boot-cols'];
}

const DEFAULT = { nav: 336, list: 300, panel: 300, navOpen: true, listOpen: true, navPinned: false, navCollapsed: false };
const expected = (layout, width, panelOpen) => {
  const g = shellGeometry(layout, width, panelOpen, false);
  return `${g.navW}px minmax(0, 1fr)` + (panelOpen && !g.panelOverlay ? ` ${g.panelW}px` : '');
};

test('the first paint uses the saved layout and the same columns React draws', () => {
  const saved = { ...DEFAULT, nav: 400, panel: 360 };
  for (const width of [900, 1280, 1712, 2560]) {
    for (const chat of [false, true]) {
      const store = { 'canopy.layout.v4': JSON.stringify(saved) };
      assert.equal(bootColumns(width, store, chat ? '?chat=MAIN-PC:s1' : ''), expected(saved, width, chat), `${width} chat=${chat}`);
    }
  }
});

test('a folded menu and the default layout match too', () => {
  const folded = { ...DEFAULT, navCollapsed: true };
  assert.equal(bootColumns(1712, { 'canopy.layout.v4': JSON.stringify(folded) }), expected(folded, 1712, false));
  assert.equal(bootColumns(2560, {}, '?chat=MAIN-PC:s1'), expected(DEFAULT, 2560, true));
});

test('the first paint keeps theme fonts named like "Curlz MT" and still drops url() and expression()', () => {
  const props = {};
  const root = { dataset: {}, classList: { add() {} }, style: { setProperty: (k, v) => { props[k] = v; } } };
  const vars = { '--font': '"Curlz MT", serif', '--bg': 'url(https://x.test/a.png)', '--fg': 'expression (alert(1))' };
  vm.runInNewContext(script, {
    document: { documentElement: root },
    localStorage: { getItem: (k) => (k === 'canopy.theme' ? JSON.stringify({ vars: { dark: vars } }) : null) },
    matchMedia: () => ({ matches: false }), innerWidth: 1712, location: { search: '' }, URLSearchParams, JSON, Math, String, isFinite,
  });
  assert.equal(props['--font'], '"Curlz MT", serif');
  assert.equal(props['--bg'], undefined);
  assert.equal(props['--fg'], undefined);
});
