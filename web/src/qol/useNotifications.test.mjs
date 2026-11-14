import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test('archived skip matches live chats by session id or claudeSessionId suffix', () => {
  const src = readFileSync(fileURLToPath(new URL('./useNotifications.ts', import.meta.url)), 'utf8');
  assert.match(src, /l\.id === suffix \|\| l\.claudeSessionId === suffix/);
  assert.doesNotMatch(src, /liveKey\(/);
});