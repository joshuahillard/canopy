import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./ThemeSection.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('Save asks Replace or Keep both before overwriting a saved theme of the same name', () => {
  assert.match(src, /if \(!choice && taken\.includes\(id\)\) \{ setSaveClash\(true\);/);
  assert.match(src, /save\('replace'\)[\s\S]*save\('keep'\)/);
});

test('themes are cards that apply on click and show pressed state', () => {
  assert.match(src, /<button key=\{s\.id\} type="button" className="cg-glass-sm th-card" aria-pressed=\{active\?\.id === s\.id\} onClick=\{\(\) => apply\(s\)\}>/);
  assert.match(src, /aria-pressed=\{!active\} onClick=\{\(\) => apply\(null\)\}/);
  assert.doesNotMatch(src, /<select/);
});

test('Add theme file posts the file text and shares the Replace and Keep flow', () => {
  assert.match(src, /'\/api\/themes\/file', 'POST', \{ text, \.\.\.\(choice && \{ \[choice\]: true \}\) \}/);
  assert.match(src, /type="file" accept="\.json,application\/json"/);
  assert.match(src, /addFile\(fileText, 'replace'\)/);
  assert.match(src, /Could not download: \$\{missing\.join/);
});

test('a Maven install (only "default") shows no theme controls', () => {
  assert.match(src, /if \(only === 'default'\) return null;/);
});
