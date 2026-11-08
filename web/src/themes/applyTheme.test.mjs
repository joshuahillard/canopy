import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSafeValue, keepBoth, previewVars } from './applyTheme.ts';

test('safe values pass and url, expression and braces are refused', () => {
  for (const v of ['#fff', 'rgb(1, 2, 3)', 'hsl(10 20% 30% / 0.5)', '"Inter", sans-serif']) assert.ok(isSafeValue(v), v);
  for (const v of ['url(x)', 'expression(1)', 'red;}', '', 5]) assert.ok(!isSafeValue(v), String(v));
});
test('previewVars maps a theme to custom properties', () => {
  const m = { bg: '#000', surface: '#111', raised: '#222', hover: '#333', border: '#444', text: '#fff', 'text-2': '#ddd', 'text-3': '#aaa', 'accent-fill': '#0af', 'accent-text': '#0cf' };
  const v = previewVars({ name: 'T', dark: m, light: m }, 'dark');
  assert.equal(v['--bg'], '#000');
  assert.equal(v['--accent-fill'], '#0af');
});

test('keepBoth renames a clashing theme to the next free id and name', () => {
  const t = { name: 'Forest', dark: {}, light: {} };
  assert.deepEqual(keepBoth(t, 'forest', ['forest']), { id: 'forest-2', theme: { ...t, name: 'Forest 2' } });
  assert.equal(keepBoth(t, 'forest', ['forest', 'forest-2', 'forest-3']).id, 'forest-4');
  assert.equal(keepBoth(t, 'a'.repeat(40), ['a'.repeat(40)]).id.length, 40);
});

test('keepBoth keeps a long name inside the 80 character limit so the copy still validates', async () => {
  const { validateTheme } = await import('../../../shared/theme.mjs');
  const colors = { bg: '#000', surface: '#111', raised: '#222', hover: '#333', border: '#444', text: '#fff', 'text-2': '#eee', 'text-3': '#ddd', 'accent-fill': '#0af', 'accent-text': '#0af' };
  for (const len of [79, 80]) {
    const t = { name: 'n'.repeat(len), dark: colors, light: colors };
    const taken = ['n', ...Array.from({ length: 9 }, (_, i) => `n-${i + 2}`)];
    const { theme } = keepBoth(t, 'n', taken);
    assert.equal(theme.name, `${'n'.repeat(77)} 11`);
    assert.ok(validateTheme(theme).ok, `name of ${len}`);
  }
});

test('the pack stylesheet and mascot load from the active theme folder', async () => {
  const { readFileSync } = await import('node:fs');
  const a = readFileSync(new URL('./applyTheme.ts', import.meta.url), 'utf8');
  assert.match(a, /\/theme\/\$\{id\}\/\$\{name\}\?v=\$\{rev\}/);
  assert.doesNotMatch(a, /href: '\/theme\.css'/);
  const d = readFileSync(new URL('../mascot/Duck.tsx', import.meta.url), 'utf8');
  assert.match(d, /packHref\(key, 'mascot\.svg'\)/);
  assert.doesNotMatch(d, /fetch\('\/mascot\.svg'\)/);
});

test('previewVars keeps a font name that contains "url" or "expression" letters', () => {
  const m = { bg: '#000', surface: '#111', raised: '#222', hover: '#333', border: '#444', text: '#fff', 'text-2': '#ddd', 'text-3': '#aaa', 'accent-fill': '#0af', 'accent-text': '#0cf' };
  const v = previewVars({ name: 'T', dark: m, light: m, fonts: { sans: '"Curlz MT"' } }, 'dark');
  assert.equal(v['--font-sans'], '"Curlz MT"');
});
