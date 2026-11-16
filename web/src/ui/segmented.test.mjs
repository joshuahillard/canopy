import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test('when value is null the first segmented option stays in the tab order', () => {
  const src = readFileSync(fileURLToPath(new URL('./Segmented.tsx', import.meta.url)), 'utf8');
  assert.match(src, /value === null \? \(i === 0 \? 0 : -1\)/);
});
