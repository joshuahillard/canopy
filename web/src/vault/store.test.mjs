import { test } from 'node:test';
import assert from 'node:assert/strict';
import { samePath, vaultState } from './store.ts';

const nook = { path: String.raw`C:\Users\joshb\Documents\Library Nook`, name: 'Library Nook', open: true };
const other = { path: 'C:/Vaults/Other', name: 'Other', open: false };
const none = { path: null, name: null, ok: false };

test('detected but not linked suggests the vault open in Obsidian', () => {
  const s = vaultState(none, [other, nook]);
  assert.equal(s.kind, 'detected');
  assert.equal(s.label, 'Library Nook detected, not linked');
  assert.equal(s.detected, nook);
  assert.equal(vaultState(none, [other]).detected, other);
});

test('nothing detected, lookup pending or failed says no vault linked', () => {
  for (const k of [[], null, 'error']) assert.deepEqual(vaultState(none, k), { kind: 'none', label: 'No vault linked' });
});

test('a linked vault wins over detection', () => {
  assert.deepEqual(vaultState({ path: nook.path, name: 'Library Nook', ok: true }, [other]), { kind: 'linked', label: 'Linked to Library Nook' });
  assert.deepEqual(vaultState({ path: nook.path, name: 'Library Nook', ok: false }, [nook]), { kind: 'unreachable', label: 'Library Nook is not reachable' });
});

test('samePath ignores slash direction and case', () => {
  assert.ok(samePath(nook.path, 'c:/users/joshb/documents/library nook'));
  assert.ok(!samePath(null, nook.path));
});
