import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isJunkName, MAX_FILE_BYTES, MAX_FILES, MAX_MSG_BYTES, formatBytes } from './attachmentTypes.ts';
import { normQueued, q } from './sessionQueue.ts';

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
