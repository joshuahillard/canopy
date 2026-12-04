import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showsSignedIn, signInOutcome, visibleAccounts } from './accounts.ts';

const acct = (id, def, status = {}) => ({ id, name: id, default: def, status: { installed: true, signedIn: false, detail: '', ...status } });

test('the default account always shows, signed in or not', () => {
  assert.deepEqual(visibleAccounts([acct('claude', true)]).map((a) => a.id), ['claude']);
  assert.deepEqual(visibleAccounts([acct('claude', true, { signedIn: true })]).map((a) => a.id), ['claude']);
});

test('a signed-out non-default account stays listed', () => {
  assert.deepEqual(visibleAccounts([acct('claude', true), acct('a2', false)]).map((a) => a.id), ['claude', 'a2']);
});

test('non-default accounts show whatever their sign-in state, unless the CLI is not installed', () => {
  const list = [acct('claude', true), acct('a2', false, { signedIn: true }), acct('a3', false, { pending: true }), acct('a4', false, { error: 'x' }), acct('a5', false, { installed: false })];
  assert.deepEqual(visibleAccounts(list).map((a) => a.id), ['claude', 'a2', 'a3', 'a4']);
});

test('a clean sign-in finish counts as done when the CLI cannot report its state', () => {
  const grok = { installed: true, signedIn: false, detail: 'Sign-in state unknown', error: null };
  assert.deepEqual(signInOutcome(grok), { ok: true, error: '' });
  assert.deepEqual(signInOutcome({ ...grok, error: 'login exited 1' }), { ok: false, error: 'login exited 1' });
  assert.equal(signInOutcome({ installed: true, signedIn: false, detail: 'Not logged in' }).ok, false);
  assert.equal(signInOutcome({ installed: true, signedIn: true, detail: '' }).ok, true);
});

test('a finished sign-in the CLI cannot confirm shows as signed in, so Sign out stays reachable', () => {
  const grok = { installed: true, signedIn: false, detail: 'Sign-in state unknown', error: null };
  assert.equal(showsSignedIn(grok, 'done'), true);
  assert.equal(showsSignedIn(grok, 'idle'), false);
  assert.equal(showsSignedIn({ installed: true, signedIn: false, detail: 'Not logged in' }, 'done'), false);
  assert.equal(showsSignedIn({ installed: true, signedIn: true, detail: '' }, 'idle'), true);
});
