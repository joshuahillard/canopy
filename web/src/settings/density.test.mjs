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
  assert.match(tokens, /--row-h-sidebar: 32px/);
  assert.match(tokens, /\.nk-compact \{[\s\S]*--row-h-sidebar: 28px/);
  assert.match(sidebar, /\.aw-chat-btn \{[\s\S]*min-height: var\(--row-h-sidebar\)/);
  assert.match(sidebar, /\[data-chat\] \{[\s\S]*min-height: var\(--row-h-sidebar\)/);
});

test('NewProject focuses the name field once on mount', () => {
  const src = readFileSync(fileURLToPath(new URL('../projects/NewProject.tsx', import.meta.url)), 'utf8');
  assert.match(src, /onCloseRef/);
  assert.match(src, /focus\(\);[\s\S]*\}, \[\]\);/);
  assert.match(src, /folderRef/);
  assert.match(src, /CreateProjectError/);
  assert.doesNotMatch(src, /nth-of-type\(3\)/);
});
