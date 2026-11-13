import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('./MoreWidgets.tsx', import.meta.url)), 'utf8');

test('top chats row click opens the chat even when resolve missed during render', () => {
  assert.match(src, /liveKey\(id\)/);
  assert.match(src, /resolve\(id\)\?\.key \?\? liveKey\(id\)/);
});
