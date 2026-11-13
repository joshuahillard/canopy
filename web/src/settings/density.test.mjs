import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test('compact density tokens tighten rows without shrinking icon buttons', () => {
  const tokens = readFileSync(fileURLToPath(new URL('../tokens.css', import.meta.url)), 'utf8');
  const sidebar = readFileSync(fileURLToPath(new URL('../sidebar.css', import.meta.url)), 'utf8');
  assert.match(tokens, /\.nk-compact \{[\s\S]*--row-h-settings: 28px/);
  assert.match(tokens, /\.nk-compact \.st-row/);
  assert.doesNotMatch(tokens, /\.nk-compact[\s\S]*--icon-btn:\s*2\dpx/);
  assert.match(sidebar, /\.aw-chat-btn \{[\s\S]*min-height: var\(--row-h-chat\)/);
});
