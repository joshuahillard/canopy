import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('a failed Skip shows its error on every step, not only the last', () => {
  const o = src('./Onboarding.tsx');
  assert.equal(o.match(/\{err && <p role="alert"/g)?.length, 1);
  assert.match(o, /\)\}\n\s+\{err && <p role="alert"[^\n]*\n\s+<\/div>\n\s+<\/main>/);
});

test('a failed folder lookup offers Back and Try again', () => {
  const l = src('./Location.tsx');
  assert.match(l, /<p role="alert"[^\n]*\{error\}<\/p>\n\s+<div className="su-actions">\n\s+<Button variant="ghost" onClick=\{onBack\}>Back<\/Button>\n\s+<Button variant="primary" onClick=\{\(\) => setAttempt\(\(n\) => n \+ 1\)\}>Try again<\/Button>/);
  assert.match(l, /\}, \[attempt\]\);/);
});
