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

test('connectors are not nav buttons; the Inbox nav opens the Inbox page', () => {
  const src = readFileSync(new URL('./Sidebar.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /title="Health"/);
  assert.doesNotMatch(src, /useConnectors|ConnectorIcon/);
  assert.match(src, /item\('inbox', Inbox, 'Inbox', \(\) => openInbox\(\)/);
});

test('settings rail is grouped App, Agents, Workspace and has Inbox and Archive', () => {
  const src = readFileSync(new URL('./settings/settingsSections.ts', import.meta.url), 'utf8');
  assert.match(src, /label: 'App'.*label: 'Agents'.*label: 'Workspace'/s);
  assert.match(src, /'inbox', 'archive', 'vault', 'board'/);
  const settings = readFileSync(new URL('./Settings.tsx', import.meta.url), 'utf8');
  assert.match(settings, /github: 'inbox'/);
  assert.match(settings, /id: 'health'|health: \{ label: 'Health'/);
});

test('old github and linear links redirect to the Inbox tabs, and the section aliases stay in Settings', async () => {
  globalThis.location = { search: '' };
  const { legacyInboxTab, readInboxRoute } = await import('./inbox/route.ts');
  assert.equal(legacyInboxTab('?view=linear'), 'linear');
  assert.equal(legacyInboxTab('?view=github'), 'github');
  assert.equal(legacyInboxTab('?view=settings&section=github'), null);
  assert.equal(legacyInboxTab('?view=settings&section=appearance'), null);
  const closed = { open: false, tab: 'github' };
  assert.deepEqual(readInboxRoute('?view=linear', closed), { open: true, tab: 'linear' });
  assert.deepEqual(readInboxRoute('?view=settings&section=github', closed), { open: false, tab: 'github' });
  assert.deepEqual(readInboxRoute('?view=inbox&tab=linear', closed), { open: true, tab: 'linear' });
  assert.deepEqual(readInboxRoute('?view=inbox&tab=bogus', { open: false, tab: 'linear' }), { open: true, tab: 'linear' });
  assert.deepEqual(readInboxRoute('?view=chats', { open: true, tab: 'linear' }), { open: false, tab: 'linear' });
});

test('settings over the Inbox keeps it open; settings alone does not open it', async () => {
  const { readInboxRoute } = await import('./inbox/route.ts');
  assert.equal(readInboxRoute('?view=settings&section=appearance', { open: true, tab: 'github' }).open, true);
  assert.equal(readInboxRoute('?view=settings&section=appearance', { open: false, tab: 'github' }).open, false);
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
