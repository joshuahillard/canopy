import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadKnown, samePath, subscribeVault, vaultState } from './store.ts';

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

test('detected-vault lookups share one request, revalidate on the next call, and recover from a failure', async () => {
  const realFetch = globalThis.fetch;
  const calls = [];
  const replies = [];
  globalThis.fetch = (url) => { calls.push(url); return replies.shift()(); };
  try {
    replies.push(() => Promise.reject(new Error('offline')));
    const [a, b] = [loadKnown(), loadKnown()];
    assert.equal(a, b);
    assert.equal(await a, 'error');
    assert.equal(calls.length, 1);

    replies.push(async () => ({ ok: true, json: async () => ({ vaults: [nook] }) }));
    assert.deepEqual(await loadKnown(), [nook]);
    assert.equal(calls.length, 2);

    replies.push(async () => ({ ok: false, status: 500 }));
    assert.deepEqual(await loadKnown(), [nook], 'a failed revalidation keeps the last good list');

    replies.push(async () => ({ ok: true, json: async () => ({ vaults: [nook, other] }) }));
    assert.deepEqual(await loadKnown(), [nook, other]);
    assert.equal(calls.length, 4);
  } finally { globalThis.fetch = realFetch; }
});

test('a failed vault load is asked again while something shows the vault', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const realFetch = globalThis.fetch;
  const replies = [() => Promise.resolve(new Response('', { status: 503 })), () => Promise.resolve(new Response(JSON.stringify({ path: 'C:/V', name: 'V', ok: true, boardsFolder: 'b', notesFolder: 'n', defaultBoard: null })))];
  let calls = 0;
  globalThis.fetch = () => { calls++; return replies.shift()(); };
  const flush = () => new Promise((r) => setImmediate(r));
  let heard = 0;
  const stop = subscribeVault(() => { heard++; });
  try {
    await flush();
    assert.equal(calls, 1);
    assert.equal(heard, 0);
    t.mock.timers.tick(5_000);
    await flush();
    assert.equal(calls, 2);
    assert.equal(heard, 1);
  } finally { stop(); globalThis.fetch = realFetch; }
});
