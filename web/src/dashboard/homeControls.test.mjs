import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'HomeControls.tsx'), 'utf8');
const start = src.indexOf('export function LayoutMenu');
const body = src.slice(start);

test('LayoutMenu focuses an item on open and handles arrow, Home and End keys', () => {
  assert.ok(start > 0);
  assert.match(body, /\.focus\(\)/, 'focuses an item when opened');
  for (const k of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape', 'Tab']) assert.ok(body.includes(`'${k}'`), `handles ${k}`);
  assert.match(body, /preventDefault\(\)/);
});

test('Tab closes the menu and focuses the trigger without preventDefault', () => {
  assert.match(body, /e\.key === 'Tab'\) \{ setOpen\(false\); root\.current\?\.querySelector\('button'\)\?\.focus\(\); return; \}/);
});

test('picking a layout returns focus to the menu button, not the page body', () => {
  assert.match(body, /onPick\(n\); setOpen\(false\); root\.current\?\.querySelector\('button'\)\?\.focus\(\);/);
});
