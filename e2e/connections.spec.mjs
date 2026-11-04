// Settings > Connections: list, add and remove a machine.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

let dir, server, base;
test.use({ viewport: { width: 1712, height: 1000 }, colorScheme: process.env.CONN_SCHEME === 'light' ? 'light' : 'dark' });

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-conn-'));
  process.env.CANOPY_CONFIG = path.join(dir, 'canopy.json');
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => {
  server.closeClients();
  const closed = new Promise((r) => server.close(r));
  server.closeAllConnections();
  await closed;
  delete process.env.CANOPY_CONFIG;
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a remote machine the engines probe reports ok shows Connected', async ({ page }) => {
  await page.route('**/api/engines', (r) => r.fulfill({ json: { updated: null, hosts: { 'STREAM-PC': { ok: true, engines: {} } } } }));
  await page.goto(`${base}/?view=settings&section=connections`);
  await page.getByRole('button', { name: 'Add machine' }).click();
  await page.getByLabel('Machine name').fill('STREAM-PC');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('machine-STREAM-PC')).toContainText('Connected');
  await page.getByTestId('machine-STREAM-PC').getByRole('button', { name: 'Remove STREAM-PC' }).click();
  await page.getByRole('button', { name: 'Remove STREAM-PC?' }).click();
});

test('connections lists machines, adds one and removes it', async ({ page }) => {
  await page.goto(`${base}/?view=settings&section=connections`);
  await expect(page.getByRole('tab', { name: 'Connections' })).toHaveAttribute('aria-selected', 'true');
  const list = page.getByTestId('machines');
  await expect(list).toContainText('This PC');
  await expect(list).toContainText('Connected');
  const shot = process.env.CONN_SHOT;
  if (shot) await page.screenshot({ path: `${shot}-list.png` });
  await page.getByRole('button', { name: 'Add machine' }).click();
  await page.getByLabel('Machine name').fill('Laptop');
  await page.getByLabel('Host').fill('josh@laptop');
  await page.getByRole('button', { name: 'Save' }).click();
  const row = page.getByTestId('machine-LAPTOP');
  await expect(row).toContainText('SSH · josh@laptop');
  await expect(row).toContainText('Offline');
  if (shot) await page.screenshot({ path: `${shot}-added.png` });
  await row.getByRole('button', { name: 'Remove LAPTOP' }).click();
  await row.getByRole('button', { name: 'Remove LAPTOP?' }).click();
  await expect(row).toHaveCount(0);
});

const RAW = [
  { id: 'claude', name: 'Claude Code', icon: 'terminal', group: 'Models', auth: 'cli-login', fields: [], actions: [], status: { installed: true, signedIn: false, detail: '' } },
  { id: 'grok', name: 'Grok', icon: 'terminal', group: 'Models', auth: 'cli-login', fields: [], actions: [], status: { installed: false, signedIn: false, detail: '' } },
  { id: 'github', name: 'GitHub', icon: 'github', group: 'Tools', auth: 'cli-login', fields: [], actions: [], status: { installed: true, signedIn: true, detail: 'joshuahillard' } },
  { id: 'jira', name: 'Jira', icon: 'plug', group: 'Tools', auth: 'cli-login', fields: [], actions: [], status: { installed: true, signedIn: false, detail: '' } },
];
const CONNECTORS = RAW.map((c) => ({ ...c, multiAccount: false, accounts: [{ id: c.id, name: c.name, default: true, status: c.status }] }));

test('connector rows, sign in post, and rail icon only when signed in', async ({ page }) => {
  const posts = [];
  await page.route('**/api/engines', (r) => r.fulfill({ json: { updated: null, hosts: { 'TEST-PC': { ok: true, engines: { claude: { version: '2.1.316 (Claude Code)', models: [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }, { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }] } } } } } }));
  await page.route('**/api/connectors', (r) => r.fulfill({ json: CONNECTORS }));
  await page.route('**/api/connectors/*/signin', (r) => { posts.push(r.request().url()); r.fulfill({ status: 202, json: { pending: true } }); });
  await page.goto(`${base}/?view=settings&section=connections`);
  await expect(page.getByTestId('connector-claude')).toContainText('2 models');
  await expect(page.getByTestId('account-claude')).not.toContainText('Signed in');
  await expect(page.getByTestId('connector-grok')).toContainText('Not installed');
  await expect(page.getByTestId('connector-grok').getByRole('button', { name: 'Sign in' })).toHaveCount(0);
  await expect(page.getByTestId('account-github')).toContainText('Signed in');
  await page.getByTestId('account-claude').getByRole('button', { name: 'Sign in' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatch(/\/api\/connectors\/claude\/signin$/);
  await expect(page.getByTestId('rail-github')).toHaveCount(0);
  await expect(page.getByTestId('rail-jira')).toHaveCount(0);
  await expect(page.getByTestId('rail-claude')).toHaveCount(0);
});
