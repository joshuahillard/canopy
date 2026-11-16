import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('./CloudAgents.tsx', import.meta.url)), 'utf8');

test('cloud agent Start opens a confirm step before launch', () => {
  assert.match(src, /GlassOverlay/);
  assert.match(src, /setConfirmId\(a\.id\)/);
  assert.match(src, /provider's paid cloud/);
  assert.doesNotMatch(src, /onClick=\{\(\) => void start\(a\.id\)\}/);
});
