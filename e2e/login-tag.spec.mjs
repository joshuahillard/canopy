// Login tags: terminal chats show in Recents only with the Everywhere filter; each row keeps its login as hover metadata, and the filter lists both logins.
//   npm --prefix web run build, then: web/node_modules/.bin/playwright test --config playwright.config.mjs e2e/login-tag.spec.mjs
// Two synthetic terminal chats whose transcripts sit under two config folders; the server maps each folder to its account.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 15_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
let dir, server, base, extraId;
const saved = {};
test.describe.configure({ mode: 'serial', timeout: 90_000 });
test.use({ viewport: { width: 1712, height: 1000 }, deviceScaleFactor: 1, colorScheme: 'dark' });

const send = (method, url, body) => fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
const hook = (event, body) => fetch(`${base}/hooks/${event}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body) });

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-login-tag-'));
  const defaultHome = path.join(dir, 'claude-default');
  fs.mkdirSync(defaultHome, { recursive: true });
  for (const [k, v] of Object.entries({
    CLAUDE_CONFIG_DIR: defaultHome, CLAUDE_PROJECTS: path.join(dir, 'claude'), CODEX_SESSIONS: path.join(dir, 'codex'),
    CANOPY_USAGE_CACHE: path.join(dir, 'usage-cache.json'), CANOPY_CONFIG: path.join(dir, 'canopy.json'),
  })) { saved[k] = process.env[k]; process.env[k] = v; }
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  // The default login is named Work and a second login Account 2, through the same endpoints the Providers page uses.
  expect((await send('PATCH', '/api/connectors/claude/accounts/claude', { name: 'Work' })).ok).toBe(true);
  const added = await send('POST', '/api/connectors/claude/accounts', { name: 'Account 2' });
  expect(added.ok).toBe(true);
  extraId = (await added.json()).id;
  const home = (await (await fetch(`${base}/api/connectors`)).json()).find((c) => c.id === 'claude').accounts.find((a) => a.id === extraId).home;
  const transcript = (root, id) => path.join(root, 'projects', '-fixture', `${id}.jsonl`);
  await hook('UserPromptSubmit', { session_id: 'login-a', cwd: '/fixture/northwind', prompt: 'Northwind login chat', transcript_path: transcript(defaultHome, 'login-a') });
  await hook('UserPromptSubmit', { session_id: 'login-b', cwd: '/fixture/globex', prompt: 'Globex login chat', transcript_path: transcript(home ?? path.join(dir, 'accounts', extraId), 'login-b') });
});

test.afterAll(async () => {
  await send('DELETE', `/api/connectors/claude/accounts/${extraId}`);
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  fs.rmSync(dir, { recursive: true, force: true });
});

const row = (page, text) => page.locator('[data-chat]').filter({ hasText: text });

test('the server puts each terminal chat on the account that holds its transcript', async () => {
  const sessions = (await (await fetch(`${base}/api/state`)).json()).sessions;
  const byId = Object.fromEntries(Object.values(sessions).map((s) => [s.session_id, s.account]));
  expect(byId['login-a']).toBe('claude');
  expect(byId['login-b']).toBe(extraId);
});

test('terminal chats join Recents with the Everywhere filter, keep their login as hover metadata, and filter by login', async ({ page }) => {
  await page.goto(base);
  await expect(row(page, 'Northwind login chat')).toHaveCount(0);
  await page.getByRole('button', { name: /^Filter chats/ }).first().click();
  const menu = page.getByRole('menu', { name: 'Filter chats' });
  await menu.getByRole('menuitemcheckbox', { name: /^Everywhere/ }).click();
  await expect(row(page, 'Northwind login chat')).toBeVisible();
  await expect(row(page, 'Northwind login chat')).toHaveAttribute('title', /#work/);
  await expect(row(page, 'Globex login chat')).toHaveAttribute('title', /#account-2/);
  await expect(row(page, 'Northwind login chat').locator('.aw-chip')).toHaveCount(0);

  await expect(menu.getByText('Login', { exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitemcheckbox', { name: /^#work/ })).toBeVisible();
  await menu.getByRole('menuitemcheckbox', { name: /^#account-2/ }).click();
  await page.keyboard.press('Escape');
  await expect(row(page, 'Globex login chat')).toBeVisible();
  await expect(row(page, 'Northwind login chat')).toHaveCount(0);
});
