import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loginTagOf } from './loginTag.ts';

const accounts = [
  { id: 'claude', name: 'Work', default: true },
  { id: 'claude-77ec39', name: 'Account 2', default: false },
  { id: 'claude-625e5f', name: 'Home & Lab!', default: false },
];

test('a chat with no account or the default id takes the default account tag', () => {
  assert.equal(loginTagOf(null, accounts), 'work');
  assert.equal(loginTagOf(undefined, accounts), 'work');
  assert.equal(loginTagOf('claude', accounts), 'work');
});

test('an extra account tags with its name as a slug', () => {
  assert.equal(loginTagOf('claude-77ec39', accounts), 'account-2');
  assert.equal(loginTagOf('claude-625e5f', accounts), 'home-lab');
});

test('a removed account or an unloaded list has no tag', () => {
  assert.equal(loginTagOf('claude-ffffff', accounts), null);
  assert.equal(loginTagOf(null, []), null);
});
