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
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('machine-STREAM-PC')).toContainText('Connected');
  await page.getByTestId('machine-STREAM-PC').getByRole('button', { name: 'Remove STREAM-PC' }).click();
  await page.getByRole('button', { name: 'Remove STREAM-PC?' }).click();
});

test('connections lists machines, adds one and removes it', async ({ page }) => {
  await page.goto(`${base}/?view=settings&section=connections`);
  await expect(page.getByRole('tab', { name: 'Providers' })).toHaveAttribute('aria-selected', 'true');
  const list = page.getByTestId('machines');
  await expect(list).toContainText('This PC');
  await expect(list).toContainText('Connected');
  const shot = process.env.CONN_SHOT;
  if (shot) await page.screenshot({ path: `${shot}-list.png` });
  await page.getByRole('button', { name: 'Add machine' }).click();
  await page.getByLabel('Machine name').fill('Laptop');
  await page.getByLabel('Host').fill('josh@laptop');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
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
  await expect(page.getByTestId('provider-claude')).toContainText('2 models available.');
  await expect(page.getByTestId('provider-claude')).not.toContainText('Signed in');
  await expect(page.getByTestId('provider-grok')).toContainText('Grok Build CLI not found');
  await expect(page.getByTestId('provider-grok').getByRole('button', { name: 'Sign in' })).toHaveCount(0);
  await page.getByTestId('provider-claude').getByRole('button', { name: 'Sign in' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatch(/\/api\/connectors\/claude\/signin$/);
  await expect(page.getByTestId('rail-github')).toHaveCount(0);
  await expect(page.getByTestId('rail-jira')).toHaveCount(0);
  await expect(page.getByTestId('rail-claude')).toHaveCount(0);
});

test('Settings > Inbox holds the GitHub and Linear sign-in; Archive lists archived projects and chats', async ({ page }) => {
  const linear = { id: 'linear', name: 'Linear', icon: 'linear', group: 'Tools', auth: 'token', fields: [{ key: 'token', label: 'API key', type: 'secret' }], actions: [], multiAccount: false, status: { installed: true, signedIn: false, detail: '' }, accounts: [] };
  await page.route('**/api/engines', (r) => r.fulfill({ json: { updated: null, hosts: {} } }));
  await page.route(/\/api\/connectors(\?refresh=1)?$/, (r) => r.fulfill({ json: [...CONNECTORS, linear] }));
  await page.goto(`${base}/?view=settings&section=inbox`);
  await expect(page.getByRole('tab', { name: 'Inbox' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('connector-github')).toContainText('Signed in');
  await expect(page.getByTestId('connector-linear')).toBeVisible();
  await page.getByRole('tab', { name: 'Archive' }).click();
  await expect(page.getByRole('heading', { name: 'Archived projects' })).toBeVisible();
  await expect(page.getByText('No archived projects.')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'List archived items in the sidebar' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Starred chats' })).toBeVisible();
  await expect(page.locator('.pv-card.cg-glass')).toHaveCount(0);
});

test('old linear and github links open the Inbox sign-in in Settings', async ({ page }) => {
  await page.route('**/api/engines', (r) => r.fulfill({ json: { updated: null, hosts: {} } }));
  await page.route(/\/api\/connectors(\?refresh=1)?$/, (r) => r.fulfill({ json: CONNECTORS }));
  await page.goto(`${base}/?view=linear`);
  await expect(page).toHaveURL(/view=inbox&tab=linear/);
  await page.goto(`${base}/?view=settings&section=github`);
  await expect(page.getByRole('tab', { name: 'Inbox' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'GitHub' })).toBeVisible();
});

const LIST_URL = /\/api\/connectors(\?refresh=1)?$/;
const MULTI = (accounts) => [{ id: 'claude', name: 'Claude Code', icon: 'terminal', group: 'Models', auth: 'cli-login', fields: [], actions: [], multiAccount: true, status: accounts[0].status, accounts }];
const acct = (id, def, status = {}) => ({ id, name: def ? 'Claude Code' : id, default: def, status: { installed: true, signedIn: false, detail: '', ...status } });

test('add account starts sign-in at once, shows progress on the account card and no new row', async ({ page }) => {
  const calls = [];
  let list = MULTI([acct('claude', true, { signedIn: true, detail: 'a@b.c' })]);
  await page.route(LIST_URL, (r) => r.fulfill({ json: list }));
  await page.route('**/api/connectors/claude/accounts', (r) => {
    calls.push('add');
    list = MULTI([list[0].accounts[0], acct('acct2', false)]);
    r.fulfill({ json: { id: 'acct2', name: 'Account 2' } });
  });
  await page.route('**/api/connectors/claude/signin', (r) => {
    calls.push(`signin:${r.request().postDataJSON().account}`);
    list = MULTI([list[0].accounts[0], acct('acct2', false, { pending: true })]);
    r.fulfill({ status: 202, json: { pending: true } });
  });
  await page.goto(`${base}/?view=settings&section=connections`);
  const card = page.getByTestId('accounts-claude');
  await expect(card).toContainText('1 account');
  await expect(card.locator('[data-testid^="account-"]')).toHaveCount(1);
  await card.getByRole('button', { name: 'Add account' }).click();
  await expect(card).toContainText('Waiting for browser…');
  expect(calls).toEqual(['add', 'signin:acct2']);
  await expect(card.locator('[data-testid^="account-"]')).toHaveCount(1);
  await expect(card.getByRole('button', { name: 'Add account' })).toHaveCount(0);
  // Sign-in finishes: the new row appears.
  list = MULTI([list[0].accounts[0], acct('acct2', false, { signedIn: true })]);
  await expect(card.getByTestId('account-acct2')).toBeVisible({ timeout: 15_000 });
  await expect(card.getByTestId('account-claude')).toBeVisible();
  await expect(card).toContainText('2 accounts');
});

test('a failed add removes the slot and shows the error on the account card', async ({ page }) => {
  const calls = [];
  let list = MULTI([acct('claude', true, { signedIn: true })]);
  await page.route(LIST_URL, (r) => r.fulfill({ json: list }));
  await page.route('**/api/connectors/claude/accounts', (r) => { calls.push('add'); r.fulfill({ json: { id: 'acct2', name: 'Account 2' } }); });
  await page.route('**/api/connectors/claude/signin', (r) => { calls.push('signin'); r.fulfill({ status: 500, json: { error: 'Browser did not open' } }); });
  await page.route('**/api/connectors/claude/accounts/acct2', (r) => { calls.push('remove'); r.fulfill({ json: { ok: true } }); });
  await page.goto(`${base}/?view=settings&section=connections`);
  const card = page.getByTestId('accounts-claude');
  await card.getByRole('button', { name: 'Add account' }).click();
  await expect(card.getByRole('alert')).toContainText('Browser did not open');
  await expect.poll(() => calls.join()).toBe('add,signin,remove');
  await expect(card.locator('[data-testid^="account-"]')).toHaveCount(1);
});

test('a stale unsigned extra account shows no row; signed-in extras show with the default', async ({ page }) => {
  let list = MULTI([acct('claude', true, { signedIn: true }), acct('acct2', false)]);
  await page.route(LIST_URL, (r) => r.fulfill({ json: list }));
  await page.goto(`${base}/?view=settings&section=connections`);
  const card = page.getByTestId('accounts-claude');
  await expect(card.getByTestId('account-claude')).toBeVisible();
  await expect(card.getByTestId('account-acct2')).toHaveCount(0);
  await expect(card).toContainText('1 account');
  await page.unroute(LIST_URL);
  list = MULTI([acct('claude', true, { signedIn: true }), acct('acct2', false, { signedIn: true })]);
  await page.route(LIST_URL, (r) => r.fulfill({ json: list }));
  await page.reload();
  await expect(card.getByTestId('account-claude')).toBeVisible();
  await expect(card.getByTestId('account-acct2')).toBeVisible();
  await expect(card).toContainText('2 accounts');
});

// Josh 2026-12-20: the Connections list ran past the sheet and the wheel could not reach Zendesk or anything below it.
for (const [width, height] of [[1712, 1000], [2560, 1440]]) {
  test(`the wheel scrolls Connections to its last row at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const many = Array.from({ length: 24 }, (_, i) => ({ ...CONNECTORS[3], id: `tool${i}`, name: `Tool ${i}`, accounts: [{ ...CONNECTORS[3].accounts[0], id: `tool${i}`, name: `Tool ${i}` }] }));
    await page.route('**/api/connectors', (r) => r.fulfill({ json: [...CONNECTORS, ...many] }));
    await page.goto(`${base}/?view=settings&section=connections`);
    const body = page.locator('.st-body');
    const last = page.getByTestId('hooks-row');
    await expect(last).toBeAttached();
    const box = await body.boundingBox();
    expect(box.height).toBeLessThanOrEqual(height);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 20_000);
    await expect.poll(async () => (await last.boundingBox()).y + (await last.boundingBox()).height).toBeLessThanOrEqual(box.y + box.height);
  });
}

test('an OAuth connector with configured:false shows admin settings; Save writes integrations and the row turns into Sign in', async ({ page }) => {
  const acme = (status) => ({ id: 'ticketdesk', name: 'Ticketdesk', icon: 'plug', group: 'Tools', auth: 'oauth', fields: [], multiAccount: false, inbox: { action: 'inbox', label: 'Tickets' }, actions: [],
    adminFields: [{ key: 'subdomain', label: 'Subdomain', type: 'text', required: true }, { key: 'clientId', label: 'Client ID', type: 'text', required: true }, { key: 'redirectPort', label: 'Redirect port', type: 'number', required: true }],
    status, accounts: [{ id: 'ticketdesk', name: 'Ticketdesk', default: true, status }] });
  let list = [acme({ installed: true, signedIn: false, configured: false, detail: "Ask your admin for Canopy's Ticketdesk settings." })];
  const puts = [];
  await page.route('**/api/engines', (r) => r.fulfill({ json: { updated: null, hosts: {} } }));
  await page.route(/\/api\/connectors(\?refresh=1)?$/, (r) => r.fulfill({ json: list }));
  await page.route('**/api/setup', (r) => {
    if (r.request().method() !== 'PUT') return r.fallback();
    puts.push(r.request().postDataJSON());
    list = [acme({ installed: true, signedIn: false, detail: 'Sign in to Ticketdesk in Settings > Connections.' })];
    r.fulfill({ json: {} });
  });
  await page.goto(`${base}/?view=settings&section=inbox`);
  const form = page.getByTestId('admin-ticketdesk');
  await expect(form).toBeVisible();
  await expect(page.getByTestId('connector-ticketdesk').getByRole('button', { name: 'Sign in' })).toHaveCount(0);
  const save = form.getByRole('button', { name: 'Save settings' });
  await expect(save).toBeDisabled();
  await form.getByLabel('Subdomain').fill('acme-test');
  await form.getByLabel('Client ID').fill('client-test');
  await form.getByLabel('Redirect port').fill('abc');
  await save.click();
  await expect(form.getByRole('alert')).toContainText('Redirect port must be a number.');
  expect(puts).toEqual([]);
  await form.getByLabel('Redirect port').fill('53682');
  const shot = process.env.CONN_SHOT;
  if (shot) await page.screenshot({ path: `${shot}-admin.png` });
  const dim = await form.evaluate((el) => {
    const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); return Math.min(m[0], m[1], m[2]); };
    return [...el.querySelectorAll('input, button, p, label')].filter((n) => n.textContent.trim() || n.value).map((n) => { const cs = getComputedStyle(n); return { t: n.tagName, size: parseFloat(cs.fontSize), min: lum(cs.color) }; });
  });
  expect(Math.min(...dim.map((d) => d.size))).toBeGreaterThanOrEqual(11.5);
  await save.click();
  expect(puts).toEqual([{ integrations: { ticketdesk: { subdomain: 'acme-test', clientId: 'client-test', redirectPort: 53682 } } }]);
  await expect(form).toHaveCount(0);
  await expect(page.getByTestId('connector-ticketdesk').getByRole('button', { name: 'Sign in' })).toBeVisible();
});
