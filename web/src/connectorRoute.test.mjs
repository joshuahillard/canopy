import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connectorStore, loadConnectors, signInConnector } from './connectors/api.ts';

const conn = (signedIn) => ({ id: 'linear', accounts: [{ status: { signedIn } }], status: { signedIn } });
let signedIn = false;
let loads = 0;
globalThis.fetch = async (url, init) => {
  const isList = String(url).startsWith('/api/connectors') && !init?.method;
  if (isList) loads++;
  return { ok: true, json: async () => (isList ? [conn(signedIn)] : { pending: false }) };
};

test('rail buttons for github and linear open the work items page', () => {
  const src = readFileSync(new URL('./Sidebar.tsx', import.meta.url), 'utf8');
  const rail = src.slice(src.indexOf('toolConnectors.map'));
  assert.match(rail.slice(0, 900), /openWorkItems\(c\.id/);
  assert.match(rail.slice(0, 900), /c\.id === 'github' \|\| c\.id === 'linear'/);
});

test('concurrent loads share one request', async () => {
  loads = 0;
  await Promise.all([loadConnectors(), loadConnectors()]);
  assert.equal(loads, 1);
});

test('signing in refreshes the shared list', async () => {
  await loadConnectors();
  assert.equal(connectorStore().list[0].status.signedIn, false);
  signedIn = true;
  await signInConnector('linear');
  assert.equal(connectorStore().list[0].status.signedIn, true);
});
