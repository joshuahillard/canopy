import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('./ForestPage.tsx', import.meta.url)), 'utf8');

test('Leave Forest asks for confirmation and names the Forest', () => {
  assert.match(src, /setLeaveConfirm\(true\)/);
  assert.match(src, /Leave \{forestName\}\?/);
  assert.doesNotMatch(src, /<Button onClick=\{async \(\) => \{ const r = await act\('api\/forest', 'DELETE'\)/);
});
