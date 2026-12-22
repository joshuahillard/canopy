import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { inboxKey, isInboxItemUnseen, markInboxSeen, seedInboxSeen, setHiddenLinear, resetInboxSeen } from './connectors/inboxSeen.ts';

const item = (id, updatedAt = '2026-11-04T10:00:00Z', provider = 'github') => ({ provider, id, updatedAt });
const T = Date.parse('2026-11-04T10:00:00Z');
const st = (o = {}) => ({ seeded: true, items: {}, hiddenLinearTeams: [], hiddenLinearProjects: [], ...o });

test('key is provider:id', () => assert.equal(inboxKey(item('u1', undefined, 'linear')), 'linear:u1'));

test('nothing is unseen before the store is seeded or while it is null', () => {
  assert.equal(isInboxItemUnseen(null, item('a')), false);
  assert.equal(isInboxItemUnseen(st({ seeded: false }), item('a')), false);
});

test('unseen when missing or updated after the stored stamp', () => {
  const s = st({ items: { 'github:a': T, 'github:b': T } });
  const items = [item('a'), item('b', '2026-11-04T11:00:00Z'), item('c')];
  assert.deepEqual(items.filter((i) => isInboxItemUnseen(s, i)).map((i) => i.id), ['b', 'c']);
});

// A fake server that follows the same rules as the real seen store.
let server, calls, fail;
beforeEach(() => {
  resetInboxSeen();
  server = st({ seeded: false }); calls = []; fail = false;
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  globalThis.fetch = async (url, init) => {
    if (fail) throw new Error('down');
    calls.push(init?.method ?? 'GET');
    if (init?.method === 'POST') {
      const b = JSON.parse(init.body);
      if (b.seed && !server.seeded) server = { ...server, seeded: true, items: { ...server.items, ...b.seed } };
      if (b.seen) server = { ...server, items: { ...server.items, ...b.seen } };
      if (b.hiddenLinearTeams) server = { ...server, hiddenLinearTeams: b.hiddenLinearTeams };
    }
    const snap = server;
    return { ok: true, json: async () => snap };
  };
});

test('seed ignores an empty list, posts stamps, mark adds more', async () => {
  await seedInboxSeen([]);
  assert.equal(calls.length, 0);
  await seedInboxSeen([item('a')]);
  // The seed stamps each item plus a `github:` key that records the source as seeded.
  assert.deepEqual(Object.keys(server.items).sort(), ['github:', 'github:a']);
  assert.equal(server.items['github:a'], T);
  await markInboxSeen([item('b')]);
  assert.equal(server.items['github:b'], T);
});

test('hidden Linear teams post to the server', async () => {
  await setHiddenLinear({ teams: ['t1'] });
  assert.deepEqual(server.hiddenLinearTeams, ['t1']);
});

test('falls back to the local copy only when the server call fails', async () => {
  fail = true;
  await seedInboxSeen([item('a')]);
  const saved = JSON.parse(localStorage.getItem('canopy.inboxSeen'));
  assert.equal(saved.seeded, true);
  assert.equal(saved.items['github:a'], T);
  await markInboxSeen([item('a', '2026-11-04T11:00:00Z')]);
  assert.equal(JSON.parse(localStorage.getItem('canopy.inboxSeen')).items['github:a'], T + 3_600_000);
});

test('server success never writes the local copy', async () => {
  await seedInboxSeen([item('a')]);
  assert.equal(localStorage.getItem('canopy.inboxSeen'), null);
});

test('one failed POST does not keep the rest of the session offline', async () => {
  await markInboxSeen([item('a')]); // loads state
  calls.length = 0;
  const ok = globalThis.fetch;
  let first = true;
  globalThis.fetch = async (url, init) => { if (init?.method === 'POST' && first) { first = false; throw new Error('blip'); } return ok(url, init); };
  await markInboxSeen([item('b')]);
  assert.equal(server.items['github:b'], undefined);
  await markInboxSeen([item('c')]);
  assert.equal(server.items['github:c'], T);
  assert.ok(calls.includes('POST'));
});

test('marks saved only locally during an outage reach the server with the next POST', async () => {
  await markInboxSeen([item('z')]); // loads state
  fail = true;
  await markInboxSeen([item('a')]);
  fail = false;
  await markInboxSeen([item('b')]);
  assert.equal(server.items['github:a'], T);
  assert.equal(server.items['github:b'], T);
});

test('overlapping commits run in order, so an older reply cannot drop a newer entry', async () => {
  await markInboxSeen([item('z')]); // loads state
  const ok = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async (url, init) => {
    if (init?.method !== 'POST') return ok(url, init);
    const slow = n++ === 0;
    const r = await ok(url, init);
    const snap = await r.json();
    if (slow) await new Promise((res) => setTimeout(res, 30));
    return { ok: true, json: async () => snap };
  };
  await Promise.all([markInboxSeen([item('a')]), markInboxSeen([item('b')])]);
  // A failing commit writes the client's own state to localStorage.
  fail = true;
  await markInboxSeen([item('y')]);
  const saved = JSON.parse(localStorage.getItem('canopy.inboxSeen'));
  assert.deepEqual(Object.keys(saved.items).sort(), ['github:a', 'github:b', 'github:y', 'github:z']);
});
