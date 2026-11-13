import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('./ProvidersPage.tsx', import.meta.url)), 'utf8');

test('Remove account uses a kit confirm that names the account', () => {
  assert.match(src, /GlassOverlay open=\{removeConfirm\}/);
  assert.match(src, /Remove \{label\}\?/);
  assert.match(src, /setRemoveConfirm\(true\)/);
  assert.doesNotMatch(src, /onClick=\{\(\) => void act\(\(\) => removeAccount/);
});
