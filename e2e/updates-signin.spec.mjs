// Update card and Settings > Connections: GitHub sign-in without a terminal. All network is stubbed; no real gh runs.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

let dir, server, base;
test.use({ viewport: { width: 1712, height: 1000 } });

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-signin-'));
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

const PROMPT = { code: 'ABCD-1234', url: 'https://github.com/login/device' };
const github = (status) => {
  const st = { installed: true, signedIn: false, detail: '', pending: false, error: null, prompt: null, ...status };
  return { id: 'github', name: 'GitHub', icon: 'github', group: 'Tools', auth: 'cli-login', fields: [], actions: [], status: st, multiAccount: false, accounts: [{ id: 'github', name: 'GitHub', default: true, status: st }] };
};

/** Stubs every endpoint the sign-in flow touches. `state.gh` is the GitHub status the connectors list returns. */
async function stub(page, state) {
  state.posts = 0;
  state.updateOk = false;
  await page.route('**/api/shell-update/latest.json', (r) => r.fulfill({ status: 204, body: '' }));
  await page.route('**/api/shell-update/status', (r) => r.fulfill({ json: { state: state.updateOk ? 'ok' : 'needs-sign-in', connector: 'github' } }));
  await page.route('**/api/connectors/github/signin', (r) => { state.posts += 1; r.fulfill({ status: 202, json: { pending: true } }); });
  await page.route((u) => u.pathname === '/api/connectors', (r) => r.fulfill({ json: [github(state.gh)] }));
}

const card = (page) => page.getByRole('region', { name: 'Canopy update sign-in' });
const withShell = (page) => page.addInitScript(() => { window.__CANOPY_SHELL__ = { version: '0.0.1' }; });

test('update card: sign in once, show the code, and disappear after success', async ({ page }) => {
  const state = { gh: { pending: true, prompt: PROMPT } };
  await withShell(page);
  await stub(page, state);
  await page.goto(`${base}/`);
  await expect(card(page)).toContainText('Sign in to GitHub to get Canopy updates');
  expect(await card(page).locator('.up-label').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(13);
  const btn = card(page).getByRole('button', { name: 'Sign in to GitHub' });
  await btn.click();
  await expect(card(page)).toContainText('Waiting for browser…');
  await expect(card(page)).toContainText('Enter code ABCD-1234 in the browser');
  await expect(card(page).getByRole('link', { name: 'Open GitHub' })).toHaveAttribute('href', PROMPT.url);
  await expect(btn).toHaveCount(0);
  expect(state.posts).toBe(1);
  state.gh = { pending: false, signedIn: true, detail: 'joshuahillard' };
  state.updateOk = true;
  await expect(card(page)).toHaveCount(0, { timeout: 15_000 });
  expect(state.posts).toBe(1);
});

test('update card: a failed sign-in shows the error and brings the button back', async ({ page }) => {
  const state = { gh: { pending: false, signedIn: false, error: 'Authentication failed' } };
  await withShell(page);
  await stub(page, state);
  await page.goto(`${base}/`);
  await card(page).getByRole('button', { name: 'Sign in to GitHub' }).click();
  await expect(card(page).getByRole('alert')).toContainText('Authentication failed', { timeout: 15_000 });
  await expect(card(page).getByRole('button', { name: 'Sign in to GitHub' })).toBeVisible();
});

test('settings inbox: GitHub row goes Sign in, Waiting for browser, Signed in', async ({ page }) => {
  const state = { gh: { pending: false, signedIn: false } };
  await stub(page, state);
  await page.goto(`${base}/?view=settings&section=inbox`);
  const row = page.getByTestId('connector-github');
  await row.getByRole('button', { name: 'Sign in' }).click();
  state.gh = { pending: true, prompt: PROMPT };
  await expect(row).toContainText('Waiting for browser…', { timeout: 15_000 });
  state.gh = { pending: false, signedIn: true, detail: 'joshuahillard' };
  await expect(row).toContainText('Signed in', { timeout: 15_000 });
  expect(state.posts).toBe(1);
});

test('update card never mentions a terminal or gh auth', async ({ page }) => {
  const state = { gh: { pending: true, prompt: PROMPT } };
  await withShell(page);
  await stub(page, state);
  await page.goto(`${base}/`);
  await card(page).getByRole('button', { name: 'Sign in to GitHub' }).click();
  await expect(card(page)).toContainText('Waiting for browser…');
  const text = await card(page).innerText();
  expect(text).not.toMatch(/terminal|gh auth/i);
});

test('update card sits below the title row, clear of the window edge and caption buttons', async ({ page }) => {
  await page.addInitScript(() => {
    window.__CANOPY_SHELL__ = { version: '0.0.1' };
    window.__TAURI_INTERNALS__ = { invoke: async (cmd) => (cmd.endsWith('is_maximized') ? false : undefined) };
  });
  await stub(page, { gh: { pending: false } });
  await page.goto(`${base}/`);
  const c = await card(page).boundingBox();
  const vw = page.viewportSize().width;
  expect(c.y).toBeGreaterThanOrEqual(44);
  expect(vw - (c.x + c.width)).toBeGreaterThanOrEqual(8);
  for (const b of await page.locator('.aw-tb-btn').all()) {
    const t = await b.boundingBox();
    expect(c.y >= t.y + t.height || c.x >= t.x + t.width || c.x + c.width <= t.x).toBe(true);
  }
});

test('update card has a dismiss control that hides it for the session', async ({ page }) => {
  await withShell(page);
  await stub(page, { gh: { pending: false } });
  await page.goto(`${base}/`);
  await expect(card(page)).toBeVisible();
  const x = card(page).getByRole('button', { name: 'Dismiss update notification' });
  const b = await x.boundingBox();
  expect(b.width).toBeGreaterThanOrEqual(24);
  expect(b.height).toBeGreaterThanOrEqual(24);
  expect(page.viewportSize().width - (b.x + b.width)).toBeGreaterThanOrEqual(8);
  await x.click();
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.aw-app')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});
