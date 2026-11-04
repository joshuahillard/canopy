import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSafeValue, previewVars } from './applyTheme.ts';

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
