import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickerRows, lastChatNote } from './accountRows.ts';

const root = '/w/customers';
const accounts = ['acme', 'globex', 'initech', 'umbrella', 'wayne'].map((k) => ({ key: k, folder: `${root}/${k}` }));
const now = Date.parse('2026-12-18T12:00:00Z');
const sessions = [
  { cwd: `${root}/globex`, updated: '2026-12-17T09:00:00Z' },
  { cwd: `${root}/acme/sub`, updated: '2026-12-18T08:00:00Z' },
  { cwd: `${root}/acme`, updated: '2026-12-10T08:00:00Z' },
  { cwd: `${root}/initech`, updated: '2026-12-01T08:00:00Z' },
  { cwd: `${root}/wayne`, updated: '2026-11-20T08:00:00Z' },
  { cwd: '/elsewhere', updated: '2026-12-18T11:00:00Z' },
];

test('Recent holds the three newest accounts, then All starts with the root and lists A to Z', () => {
  const rows = pickerRows(root, accounts, sessions, '', now);
  assert.deepEqual(rows.filter((r) => r.section === 'Recent').map((r) => r.key), ['acme', 'globex', 'initech']);
  const all = rows.filter((r) => r.section === 'All');
  assert.equal(all[0].root, true);
  assert.equal(all[0].folder, root);
  assert.deepEqual(all.slice(1).map((r) => r.key), ['acme', 'globex', 'initech', 'umbrella', 'wayne']);
});

test('a query keeps matching accounts only, with no Recent and no root row', () => {
  const rows = pickerRows(root, accounts, sessions, ' GLO', now);
  assert.deepEqual(rows.map((r) => [r.section, r.key]), [['All', 'globex']]);
  assert.deepEqual(pickerRows(root, accounts, sessions, 'zzz', now), []);
});

test('the note shows the last chat from Canopy sessions in that folder, or none', () => {
  const rows = pickerRows(root, accounts, sessions, '', now);
  assert.equal(rows.find((r) => r.section === 'Recent' && r.key === 'acme').note, 'Last chat today');
  assert.equal(rows.find((r) => r.section === 'Recent' && r.key === 'globex').note, 'Last chat yesterday');
  assert.equal(rows.find((r) => r.section === 'All' && r.key === 'umbrella').note, 'No chats yet');
  assert.equal(lastChatNote('2026-12-15T12:00:00Z', now), 'Last chat 3 days ago');
});

test('today and yesterday follow calendar days, not elapsed hours', () => {
  const justAfterMidnight = new Date(2026, 11, 18, 0, 10).getTime();
  assert.equal(lastChatNote(new Date(2026, 11, 17, 23, 50).toISOString(), justAfterMidnight), 'Last chat yesterday');
  assert.equal(lastChatNote(new Date(2026, 11, 18, 0, 5).toISOString(), justAfterMidnight), 'Last chat today');
  assert.equal(lastChatNote(new Date(2026, 11, 16, 23, 50).toISOString(), justAfterMidnight), 'Last chat 2 days ago');
});
