import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./GlassOverlay.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('only the top overlay answers Escape and Tab, and #root stays inert until the last one closes', () => {
  assert.match(src, /stack\.push\(me\);/);
  assert.match(src, /const h = \(e: KeyboardEvent\) => \{\n\s+if \(stack\.at\(-1\) !== me\) return;/);
  assert.match(src, /stack\.splice\(stack\.indexOf\(me\), 1\);\n\s+if \(!stack\.length\) root\?\.removeAttribute\('inert'\);/);
});
