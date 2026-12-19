import { test } from 'node:test';
import assert from 'node:assert/strict';
import { automationSignedOut, hooksMessage, machineUp } from './connectionsModel.ts';

test('an empty changed list means the hooks were already in place', () => {
  assert.equal(hooksMessage({ ok: true, changed: [] }), 'Hooks are already in place.');
  assert.equal(hooksMessage({ ok: true, changed: ['PreToolUse'] }), 'Hooks repaired.');
  assert.equal(hooksMessage({ ok: false }), 'Hook repair failed.');
});

test('a machine without SSH is up while it sends events, and an SSH machine follows its probe', () => {
  const now = Date.parse('2026-11-06T12:00:00Z');
  const recent = '2026-11-06T11:59:00Z';
  const old = '2026-11-06T10:00:00Z';
  assert.equal(machineUp({ local: false }, false, recent, now), true);
  assert.equal(machineUp({ local: false }, false, old, now), false);
  assert.equal(machineUp({ local: false }, false, null, now), false);
  assert.equal(machineUp({ local: false, ssh: 'josh@pc' }, false, recent, now), false);
  assert.equal(machineUp({ local: false, ssh: 'josh@pc' }, true, null, now), true);
  assert.equal(machineUp({ local: true }, false, null, now), true);
});

test('automationSignedOut is true only for the signed-out account whose folder is the automation login', () => {
  const dir = '/data/claude-account';
  const maven = { home: dir };
  assert.equal(automationSignedOut({ configDir: dir, signedIn: false }, maven), true);
  assert.equal(automationSignedOut({ configDir: dir, signedIn: false }, { home: '/data/accounts/claude-ffffff' }), false);
  assert.equal(automationSignedOut({ configDir: dir, signedIn: false }, {}), false);
  assert.equal(automationSignedOut({ configDir: dir, signedIn: null }, maven), false);
  assert.equal(automationSignedOut({ configDir: dir, signedIn: true }, maven), false);
  assert.equal(automationSignedOut(null, maven), false);
  assert.equal(automationSignedOut({ configDir: `${dir}/`, signedIn: false }, maven), true);
  assert.equal(automationSignedOut({ configDir: dir, signedIn: false }, { home: `${dir}\\` }), true);
});
