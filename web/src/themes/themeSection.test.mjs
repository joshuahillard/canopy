import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./ThemeSection.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('Save asks Replace or Keep both before overwriting a saved theme of the same name', () => {
  assert.match(src, /if \(!choice && taken\.includes\(id\)\) \{ setSaveClash\(true\);/);
  assert.match(src, /save\('replace'\)[\s\S]*save\('keep'\)/);
});

test('an applied unsaved theme shows in the Theme menu, so picking Default undoes it', () => {
  assert.match(src, /\{active && !saved\.some\(\(s\) => s\.id === active\.id\) && <option value=\{active\.id\}>/);
  assert.match(src, /value=\{active\?\.id \?\? ''\}/);
});
