import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Yesterday steps back one calendar day instead of 24 hours', () => {
  const src = readFileSync(new URL('./homeParts.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.doesNotMatch(src, /dayStart\(now\) - DAY/);
  assert.match(src, /yesterday\.setDate\(yesterday\.getDate\(\) - 1\);\n\s+if \(dayStart\(last\) === yesterday\.getTime\(\)\) return 'Yesterday';/);
});
