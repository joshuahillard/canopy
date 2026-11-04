import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleAccounts } from './accounts.ts';

const acct = (id, def, status = {}) => ({ id, name: id, default: def, status: { installed: true, signedIn: false, detail: '', ...status } });

test('the default account always shows, signed in or not', () => {
  assert.deepEqual(visibleAccounts([acct('claude', true)]).map((a) => a.id), ['claude']);
  assert.deepEqual(visibleAccounts([acct('claude', true, { signedIn: true })]).map((a) => a.id), ['claude']);
});

test('an empty non-default slot is hidden', () => {
  assert.deepEqual(visibleAccounts([acct('claude', true), acct('a2', false)]).map((a) => a.id), ['claude']);
});

test('non-default accounts show when signed in or pending', () => {
  const list = [acct('claude', true), acct('a2', false, { signedIn: true }), acct('a3', false, { pending: true }), acct('a4', false, { error: 'x' })];
  assert.deepEqual(visibleAccounts(list).map((a) => a.id), ['claude', 'a2', 'a3']);
});
