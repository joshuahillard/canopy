import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'HomeControls.tsx'), 'utf8');

test('Home header controls use the kit Menu and Segmented', () => {
  assert.match(src, /from '\.\.\/ui'/);
  assert.match(src, /export function RangeSegment[\s\S]*<Segmented/);
  assert.match(src, /export function LayoutMenu[\s\S]*<Menu/);
  assert.match(src, /iconOnly=\{icon\}/);
});
