import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openTabFor } from './chatKeys.ts';

const lives = [{ id: 'a1', host: 'MAIN-PC', claudeSessionId: 's-9' }, { id: 'b2', host: 'MAIN-PC', claudeSessionId: null }];
const sessions = { 'MAIN-PC:s-9': { key: 'MAIN-PC:s-9', host: 'MAIN-PC', session_id: 's-9' } };

test('same key returns itself', () => {
  assert.equal(openTabFor(['home', 'live:a1'], 'live:a1', lives, sessions), 'live:a1');
});
test('hook key finds the tab opened as live:<id>', () => {
  assert.equal(openTabFor(['home', 'live:a1'], 'MAIN-PC:s-9', lives, sessions), 'live:a1');
});
test('live key finds the tab opened under the hook key', () => {
  assert.equal(openTabFor(['home', 'MAIN-PC:s-9'], 'live:a1', lives, sessions), 'MAIN-PC:s-9');
});
test('other host with the same session id is not an alias', () => {
  assert.equal(openTabFor(['live:a1'], 'STREAM-PC:s-9', lives, { 'STREAM-PC:s-9': { key: 'STREAM-PC:s-9', host: 'STREAM-PC', session_id: 's-9' } }), null);
});
test('unrelated or unlinked chat returns null', () => {
  assert.equal(openTabFor(['live:a1'], 'live:b2', lives, sessions), null);
});
