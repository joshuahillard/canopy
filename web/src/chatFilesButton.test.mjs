import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const header = readFileSync(fileURLToPath(new URL('./ChatHeader.tsx', import.meta.url)), 'utf8');
const chat = readFileSync(fileURLToPath(new URL('./Chat.tsx', import.meta.url)), 'utf8');

test('Files button uses live session id and trail file edits', () => {
  assert.match(chat, /sessionHasFileEdits/);
  assert.match(chat, /session\?\.session_id \?\? info\?\.claudeSessionId/);
  assert.doesNotMatch(chat, /onFiles=\{!TEAM && session\?\.session_id/);
});

test('the chat bar offers Files through the overflow menu only when there is a handler', () => {
  assert.match(header, /onFiles && item\('__files', 'Files'/);
  assert.match(header, /onSelect=\{onSelect\}/);
});
