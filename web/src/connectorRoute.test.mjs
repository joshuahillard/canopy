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

test('github and health are not in the nav; linear rail button opens the work items page', () => {
  const src = readFileSync(new URL('./Sidebar.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /title="Health"/);
  assert.match(src, /c\.id !== 'github'/);
  const rail = src.slice(src.indexOf('toolConnectors.map'));
  assert.match(rail.slice(0, 900), /c\.id === 'linear' \? \(\) => openWorkItems\('linear'\)/);
});

test('settings sections include github and health', () => {
  const src = readFileSync(new URL('./Settings.tsx', import.meta.url), 'utf8');
  assert.match(src, /id: 'github', label: 'GitHub'/);
  assert.match(src, /id: 'health', label: 'Health'/);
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
