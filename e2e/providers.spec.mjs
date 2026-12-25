// Settings > Providers end-to-end: Accounts, Usage and privacy, Agent CLIs (installed or not), usage meters, email mask.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/providers.spec.mjs --reporter=line
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

let dir, server, base;
test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1400, height: 1000 } });

const found = {
  updated: new Date().toISOString(),
  hosts: { 'TEST-PC': { ok: true, engines: {
    claude: { version: '2.1.316 (Claude Code)', models: [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }, { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }] },
    codex: { version: 'codex-cli 0.166.0', models: [{ id: 'gpt-6.1-sol', label: 'GPT-6.1-Sol' }, { id: 'gpt-6-luna', label: 'GPT-6-Luna' }] },
  } } },
};
const engines = { get: () => found, busy: () => false, refresh: async () => found };
const limits = {
  // The page asks per account (?account=<id>); only the default account has a usage reading.
  get: async ({ account } = {}) => (account === 'claude-ab12'
    ? { status: 'unavailable', plan: null, account: null, session: null, weekly: null, updatedAt: null }
    : {
      status: 'ok', plan: 'max', account: 'test@example.com',
      session: null,
      weekly: { usedPercent: 43, resetsAt: new Date(Date.now() + 26 * 3600_000).toISOString() },
      updatedAt: Date.now(),
    }),
};

const cn = (id, name, group, installed, signedIn, extra = {}) => {
  const status = { installed, signedIn, detail: '', pending: false, error: null, prompt: null };
  return { id, name, icon: 'terminal', group, auth: 'cli-login', fields: [], actions: [], multiAccount: false, status, accounts: [{ id, name: 'Default', default: true, status }], ...extra };
};
const second = { id: 'claude-ab12', name: 'Work', default: false, status: { installed: true, signedIn: true, detail: 'Signed in as work@example.com', pending: false, error: null, prompt: null } };
const claudeConnector = cn('claude', 'Claude Code', 'Models', true, true, { multiAccount: true });
claudeConnector.accounts.push(second);
const CONNECTORS = [
  claudeConnector, cn('codex', 'Codex', 'Models', true, true, { multiAccount: true }),
  cn('cursor', 'Cursor', 'Models', false, false), cn('antigravity', 'Antigravity', 'Models', false, false), cn('grok', 'Grok', 'Models', false, false),
  cn('github', 'GitHub', 'Tools', true, true), cn('linear', 'Linear', 'Tools', true, false),
];
const stubConnectors = (page) => page.route((u) => u.pathname === '/api/connectors', (r) => r.fulfill({ json: CONNECTORS }));
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('canopy.settings')));

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-providers-'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions'), engines, limits });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  server.closeClients();
  const closed = new Promise((r) => server.close(r));
  server.closeAllConnections();
  await closed;
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Providers has Accounts, Usage and privacy, then Agent CLIs, in that order, on glass', async ({ page }) => {
  await stubConnectors(page);
  await page.goto(`${base}/?view=settings&section=models`);
  await expect(page.getByRole('tab', { name: 'Providers' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Accounts', level: 4 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Providers' })).toHaveCount(1);
  const tops = await page.evaluate(() => ['Accounts', 'Usage and privacy', 'Agent CLIs', 'New chats', 'Your machines'].map((t) => [...document.querySelectorAll('h4')].find((h) => h.textContent === t)?.getBoundingClientRect().top ?? -1));
  expect(tops.every((t, i) => t > 0 && (i === 0 || t > tops[i - 1]))).toBe(true);
  await expect(page.getByTestId('machines')).toBeVisible();
  for (const t of ['Claude usage', 'Tools', 'Privacy', 'Connectors']) await expect(page.getByRole('heading', { name: t, level: 4, exact: true })).toHaveCount(0);
  await expect(page.getByTestId('github-section')).toHaveCount(0);
  await expect(page.getByTestId('accounts-claude').locator('xpath=..')).toHaveClass(/pv-card/);
});

test('Plugins load error shows only the error and Retry', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/config/plugins', (r) => { calls += 1; return calls === 1 ? r.fulfill({ status: 500, json: { error: 'Could not read plugins' } }) : r.fulfill({ json: { installed: [], available: [] } }); });
  await page.goto(`${base}/?view=settings&section=plugins`);
  await expect(page.getByRole('alert')).toContainText('Could not read plugins');
  await expect(page.getByText('Nothing installed.')).toHaveCount(0);
  await expect(page.getByText('Nothing available.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('Nothing installed.')).toBeVisible();
});

test('MCP config sample is a placeholder, and Shortcuts rows keep one height', async ({ page }) => {
  await page.goto(`${base}/?view=settings&section=mcp`);
  const box = page.getByLabel('Server config JSON');
  await expect(box).toHaveValue('');
  await expect(box).toHaveAttribute('placeholder', /package-name/);
  await page.getByRole('tab', { name: 'Shortcuts' }).click();
  const heights = await page.locator('.st-row').evaluateAll((rows) => rows.map((r) => Math.round(r.getBoundingClientRect().height)));
  expect(new Set(heights.slice(0, 3)).size).toBe(1);
});

test('accounts: usage meter, default tag, rename and remove, show remaining and email mask', async ({ page }) => {
  await stubConnectors(page);
  await page.goto(`${base}/?view=settings&section=providers`);
  const card = page.getByTestId('accounts-claude');
  await expect(card).toContainText('2 accounts');
  await expect(page.getByTestId('accounts-codex')).toContainText('1 account');
  await expect(page.getByTestId('accounts-cursor')).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Add account' })).toBeEnabled();

  const account = page.getByTestId('account-claude');
  await expect(account).toContainText('Default account');
  await expect(account).toContainText('Max');
  await expect(account).toContainText('test@example.com');
  await expect(account.locator('.pv-badge')).toHaveText('Default');
  await expect(account.getByRole('button', { name: 'Rename Default account' })).toBeVisible();
  await expect(account.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
  await expect(account.getByRole('meter', { name: 'Weekly limit' })).toHaveAttribute('aria-valuenow', '57');
  await expect(account.getByRole('meter', { name: 'Weekly limit' })).toContainText('57% left');
  expect((await account.getByRole('meter', { name: 'Weekly limit' }).boundingBox()).height).toBeLessThan(30);
  expect((await account.getByRole('meter', { name: 'Weekly limit' }).boundingBox()).width).toBeGreaterThan(150);
  const extra = page.getByTestId(`account-${second.id}`);
  await expect(extra).toContainText('Work');
  await expect(extra.getByRole('button', { name: 'Remove Work' })).toBeVisible();
  await expect(extra.getByRole('meter')).toHaveCount(0);

  await page.getByRole('switch', { name: 'Show remaining usage' }).click();
  await expect(account.getByRole('meter', { name: 'Weekly limit' })).toHaveAttribute('aria-valuenow', '43');
  await expect(account.getByRole('meter', { name: 'Weekly limit' })).toContainText('43% used');
  expect((await saved(page)).providers.showRemaining).toBe(false);

  await page.getByRole('switch', { name: 'Mask account emails' }).click();
  await expect(account.getByRole('button', { name: 'Show account email' })).toHaveClass(/pv-blur/);
});

test('Agent CLIs lists every provider, installed or not, and switches default and picker', async ({ page }) => {
  await stubConnectors(page);
  await page.goto(`${base}/?view=settings&section=providers`);
  const claude = page.getByTestId('provider-claude');
  const codex = page.getByTestId('provider-codex');
  for (const id of ['claude', 'codex', 'cursor', 'antigravity', 'grok', 'opencode', 'pi', 'devin']) await expect(page.getByTestId(`provider-${id}`)).toHaveCount(1);
  await expect(claude).toContainText('2 models available.');
  await expect(claude.locator('.pv-badge')).toHaveText('Default');
  await expect(claude.getByRole('button', { name: 'Default', exact: true })).toBeDisabled();
  await expect(page.getByTestId('provider-cursor')).toContainText('Cursor CLI not found. Install it, or restart Canopy if it is already installed.');
  await expect(page.getByTestId('provider-pi')).toContainText('npm i -g @earendil-works/pi-coding-agent');
  await expect(page.getByTestId('provider-opencode').getByRole('switch')).toHaveCount(0);
  await expect(page.getByTestId('provider-opencode').getByRole('button', { name: 'Use by default' })).toBeDisabled();

  await codex.getByRole('button', { name: 'Codex model for new chats' }).click();
  await page.getByRole('menuitemradio', { name: 'GPT-6 Luna' }).click();
  await codex.getByRole('button', { name: 'Use by default' }).click();
  await expect(codex.locator('.pv-badge')).toHaveText('Default');
  await expect(claude.getByRole('button', { name: 'Use by default' })).toBeEnabled();
  expect((await saved(page)).sessions.model).toBe('gpt-6-luna');

  await claude.getByRole('switch', { name: 'Show Claude Code in model picker' }).click();
  expect((await saved(page)).providers.hidden).toEqual(['claude']);
  await expect(claude.getByRole('switch', { name: 'Show Claude Code in model picker' })).toHaveAttribute('aria-checked', 'false');
  expect(await codex.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
});

test('the scope menu starts on Global', async ({ page }) => {
  await stubConnectors(page);
  await page.goto(`${base}/?view=settings&section=providers`);
  const scope = page.getByRole('button', { name: 'Provider defaults scope' });
  await expect(scope).toContainText('Global');
  await scope.click();
  await expect(page.getByRole('menuitemradio', { name: 'Global' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
});

test('old github links open Settings > Inbox, not a Providers section', async ({ page }) => {
  await stubConnectors(page);
  await page.goto(`${base}/?view=github`);
  await expect(page).toHaveURL(/view=inbox&tab=github/);
  await page.goto(`${base}/?view=settings&section=providers`);
  await expect(page.getByTestId('github-section')).toHaveCount(0);
  await expect(page.getByTestId('provider-github')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Pull requests and issues/ })).toHaveCount(0);
});

test('New chats can start on another account, and New chat sends it', async ({ page }) => {
  await stubConnectors(page);
  const posts = [];
  await page.route((u) => u.pathname === '/api/sessions', (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    posts.push(r.request().postDataJSON());
    return r.fulfill({ json: { id: 'new-1' } });
  });
  await page.goto(`${base}/?view=settings&section=providers`);
  const pick = page.getByRole('button', { name: 'Claude Code account for new chats' });
  await expect(pick).toContainText('Default');
  await expect(page.getByRole('button', { name: 'Codex account for new chats' })).toHaveCount(0);
  await pick.click();
  await page.getByRole('menuitemradio', { name: /^Work/ }).click();
  expect((await saved(page)).sessions.account).toEqual({ claude: 'claude-ab12' });
  await page.goto(base);
  await page.getByRole('combobox', { name: 'Folder' }).fill('C:/work/acct');
  await expect(page.getByRole('button', { name: 'Work, account' })).toBeVisible();
  await page.getByLabel('First prompt').fill('hello');
  await page.keyboard.press('Enter');
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({ account: 'claude-ab12', prompt: 'hello' });
});

test('Antigravity installed: its row lists its models and shows no CLI-not-found hint', async ({ page }) => {
  const host = found.hosts['TEST-PC'].engines;
  host.antigravity = { version: '1.0.0', path: 'C:/synthetic/antigravity', models: [{ id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' }, { id: 'gemini-4-carbon-medium', label: 'Gemini Carbon (Medium)' }] };
  const installed = cn('antigravity', 'Antigravity', 'Models', true, true);
  installed.accounts[0].status.detail = 'Signed in as you@example.com';
  installed.status.detail = 'Signed in as you@example.com';
  try {
    await page.route((u) => u.pathname === '/api/connectors', (r) => r.fulfill({ json: CONNECTORS.map((c) => (c.id === 'antigravity' ? installed : c)) }));
    await page.goto(`${base}/?view=settings&section=providers`);
    const row = page.getByTestId('provider-antigravity');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('2 models available.');
    await expect(row).not.toContainText('not found');
  } finally {
    delete host.antigravity;
  }
});

test('the model picker has a Gemini tab and picking Gemini Neon (High) sets the composer model', async ({ page }) => {
  // The composer starts chats on this machine, so the model must be found on it.
  const { machines } = await (await page.request.get(`${base}/api/setup`)).json();
  const local = machines.find((m) => m.local).name;
  found.hosts[local] = { ok: true, engines: { antigravity: { version: '1.0.0', path: 'C:/synthetic/antigravity', models: [{ id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' }] } } };
  try {
    await page.goto(base);
    await page.getByRole('button', { name: /^Model: / }).click();
    const picker = page.getByRole('dialog', { name: 'Choose a model' });
    await picker.getByRole('tab', { name: /^Gemini/ }).click();
    await picker.getByRole('option', { name: /^Gemini Neon \(High\)/ }).click();
    await expect(page.getByRole('button', { name: 'Model: Gemini Neon (High)' })).toBeVisible();
  } finally {
    delete found.hosts[local];
  }
});

test('Antigravity missing: the row still shows the CLI-not-found hint', async ({ page }) => {
  await stubConnectors(page);
  await page.goto(`${base}/?view=settings&section=providers`);
  await expect(page.getByTestId('provider-antigravity')).toContainText('Antigravity CLI not found. Install it, or restart Canopy if it is already installed.');
});
