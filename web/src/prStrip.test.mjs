import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./PrStrip.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('a failed poll keeps the last pull instead of clearing the strip', () => {
  assert.doesNotMatch(src, /catch \{[^}]*setPull\(null\)/);
});
