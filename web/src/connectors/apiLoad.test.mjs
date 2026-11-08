import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConnectors, signOutConnector, connectorStore } from './api.ts';

const conn = (id) => ({ id, accounts: [] });

test('an older connector load that lands late does not overwrite the refreshed list', async () => {
  const pending = [];
  globalThis.fetch = (url) => {
    if (String(url).startsWith('/api/connectors?') || url === '/api/connectors') {
      return new Promise((resolve) => pending.push((list) => resolve(new Response(JSON.stringify(list), { status: 200 }))));
    }
    return Promise.resolve(new Response('{"ok":true}', { status: 200 }));
  };
  const older = loadConnectors();
  const refreshed = signOutConnector('x');
  while (pending.length < 2) await new Promise((r) => setTimeout(r, 5));
  pending[1]([conn('new')]);
  await refreshed;
  pending[0]([conn('old')]);
  await older;
  assert.deepEqual(connectorStore().list.map((c) => c.id), ['new']);
});
