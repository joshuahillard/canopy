import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { GROUPS } from './AddWidgetTray.tsx'; export { WIDGET_IDS } from './types.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'neutral', jsx: 'automatic', mainFields: ['module', 'main'],
  define: { 'process.env.NODE_ENV': '"production"' },
});
const { GROUPS, WIDGET_IDS } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('every widget can be added back from the tray once hidden', () => {
  const listed = GROUPS.flatMap((g) => g.ids);
  assert.deepEqual(WIDGET_IDS.filter((id) => !listed.includes(id)), []);
  assert.equal(new Set(listed).size, listed.length, 'each widget appears once');
});

test('Home always offers an Add widget button that opens the tray in a glass overlay', async () => {
  const { readFileSync } = await import('node:fs');
  const home = readFileSync(new URL('../Home.tsx', import.meta.url), 'utf8');
  assert.match(home, /const addWidget = <Button[\s\S]*?>Add widget<\/Button>/);
  assert.equal((home.match(/\{addWidget\}/g) ?? []).length, 2, 'shown in view and edit mode');
  assert.match(home, /<GlassOverlay open=\{adding\}[\s\S]*<AddWidgetTray/);
  const tray = readFileSync(new URL('./AddWidgetTray.tsx', import.meta.url), 'utf8');
  assert.match(tray, /Every widget is already on the dashboard/);
});
