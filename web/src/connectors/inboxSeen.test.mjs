import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { isInboxItemUnseen, resetInboxSeen, seedInboxSeen } from './inboxSeen.ts';

const item = (provider, id) => ({ provider, id, updatedAt: '2026-11-04T10:00:00Z' });
let server;
beforeEach(() => {
  resetInboxSeen();
  server = { seeded: false, items: {}, hiddenLinearTeams: [], hiddenLinearProjects: [] };
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  globalThis.fetch = async (url, init) => {
    if (init?.method === 'POST') {
      const b = JSON.parse(init.body);
      if (b.seed && !server.seeded) server = { ...server, seeded: true, items: { ...server.items, ...b.seed } };
      if (b.seen) server = { ...server, items: { ...server.items, ...b.seen } };
    }
    return { ok: true, json: async () => server };
  };
});

test('a source connected after the first seed has its old items remembered, not counted unread', async () => {
  await seedInboxSeen([item('github', 'g1')]);
  assert.equal(server.seeded, true);
  const linear = [item('linear', 'l1'), item('linear', 'l2')];
  await seedInboxSeen(linear);
  assert.ok(server.items['linear:l1'] && server.items['linear:l2']);
  // A later Linear item is still new.
  await seedInboxSeen([...linear, item('linear', 'l3')]);
  assert.equal(server.items['linear:l3'], undefined);
  assert.equal(isInboxItemUnseen(server, item('linear', 'l3')), true);
});

test('a source whose first fetch is empty still badges its first new item', async () => {
  await seedInboxSeen([item('github', 'g1')], ['github']);
  await seedInboxSeen([], ['linear']);
  await seedInboxSeen([item('linear', 'l1')], ['linear']);
  assert.equal(server.items['linear:l1'], undefined);
  assert.equal(isInboxItemUnseen(server, item('linear', 'l1')), true);
});

test('when every source is empty on the first fetch, the first item later is still new', async () => {
  await seedInboxSeen([], ['github']);
  assert.equal(server.seeded, true);
  await seedInboxSeen([item('github', 'g1')], ['github']);
  assert.equal(isInboxItemUnseen(server, item('github', 'g1')), true);
});
