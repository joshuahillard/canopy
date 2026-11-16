import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isJunkName, MAX_FILE_BYTES, MAX_FILES, MAX_MSG_BYTES, formatBytes } from './attachmentTypes.ts';
import { normQueued, q } from './sessionQueue.ts';

const src = (name) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), name), 'utf8');

test('junk file names are skipped', () => {
  assert.equal(isJunkName('.DS_Store'), true);
  assert.equal(isJunkName('Thumbs.db'), true);
  assert.equal(isJunkName('desktop.ini'), true);
  assert.equal(isJunkName('notes.txt'), false);
});

test('formatBytes renders human sizes', () => {
  assert.match(formatBytes(500), /500 B/);
  assert.match(formatBytes(2048), /KB/);
  assert.match(formatBytes(3 * 1024 * 1024), /MB/);
});

test('queue migration reads legacy strings and objects', () => {
  assert.deepEqual(normQueued('hello'), q('hello'));
  assert.deepEqual(normQueued({ text: 'x', attachments: ['a'] }), q('x', ['a']));
  assert.equal(normQueued(null), null);
});

test('limits match spec', () => {
  assert.equal(MAX_FILES, 20);
  assert.equal(MAX_FILE_BYTES, 20 * 1024 * 1024);
  assert.equal(MAX_MSG_BYTES, 50 * 1024 * 1024);
});

test('finding 4: each upload tracks its own token', () => {
  const code = src('useAttachments.ts');
  assert.match(code, /uploadToken/);
  assert.doesNotMatch(code, /rev\.current/);
});

test('finding 5: steer now does not restore composer chips', () => {
  const line = src('Composer.tsx').split('\n').find((l) => l.includes('Steer now'));
  assert.ok(line);
  assert.doesNotMatch(line, /restoreMeta/);
});
