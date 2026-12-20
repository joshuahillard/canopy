import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountOf } from './accountOf.ts';
import { pickerRows, countsNote } from '../projects/accountRows.ts';

const accounts = [{ key: 'acme', folder: '/w/customers/acme' }, { key: 'acme-health', folder: '/w/customers/acme-health' }, { key: 'nested', folder: '/w/customers/acme/nested' }];

test('accountOf picks the longest folder that is the cwd or a parent of it', () => {
  assert.equal(accountOf(accounts, '/w/customers/acme')?.key, 'acme');
  assert.equal(accountOf(accounts, '/w/customers/acme/nested/deep')?.key, 'nested');
  assert.equal(accountOf(accounts, '/w/customers/acme-health/x')?.key, 'acme-health');
  assert.equal(accountOf(accounts, '/w/customers/acme2'), null);
  assert.equal(accountOf(accounts, '/w/customers'), null);
  assert.equal(accountOf(accounts, null), null);
});

test('the picker note adds open and blocked counts only when the server sent them', () => {
  assert.equal(countsNote({}), '');
  assert.equal(countsNote({ open: 3, blocked: 0 }), '3 open');
  assert.equal(countsNote({ open: 3, blocked: 1 }), '3 open · 1 blocked');
  const rows = pickerRows('/w', [{ key: 'a', folder: '/w/a', open: 2, blocked: 1 }], [], '', Date.now());
  assert.equal(rows.at(-1).note, 'No chats yet · 2 open · 1 blocked');
});
