// Settings > Providers end-to-end: CLI rows, use by default, show in picker, account usage, email mask.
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
  get: async () => ({
    status: 'ok', plan: 'max', account: 'test@example.com',
    session: null,
    weekly: { usedPercent: 43, resetsAt: new Date(Date.now() + 26 * 3600_000).toISOString() },
    updatedAt: Date.now(),
  }),
};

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

test('providers lists CLIs, switches the default and hides a provider from the picker', async ({ page }) => {
  await page.goto(`${base}/?view=settings&section=models`);
  await expect(page.getByRole('tab', { name: 'Providers' })).toHaveAttribute('aria-selected', 'true');
  const claude = page.getByTestId('provider-claude');
  const codex = page.getByTestId('provider-codex');
  await expect(claude).toContainText('2 models available');
  await expect(claude.locator('.pv-badge')).toHaveText('Default');
  await expect(claude.getByRole('button', { name: 'Use by default' })).toHaveCount(0);
  await expect(page.getByTestId('provider-cursor')).toContainText('Not found');

  await codex.getByLabel('Codex model for new chats').selectOption('gpt-6-luna');
  await codex.getByRole('button', { name: 'Use by default' }).click();
  await expect(codex.locator('.pv-badge')).toHaveText('Default');
  await expect(claude.getByRole('button', { name: 'Use by default' })).toBeEnabled();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('canopy.settings')).sessions.model)).toBe('gpt-6-luna');

  await claude.getByRole('switch', { name: 'Show Claude Code in model picker' }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('canopy.settings')).providers.hidden)).toEqual(['claude']);

  const account = page.getByTestId('account-claude');
  await expect(account).toContainText('test@example.com');
  await expect(account.getByRole('meter', { name: 'Weekly limit' })).toHaveAttribute('aria-valuenow', '57');
  await page.getByRole('switch', { name: 'Mask account emails' }).click();
  await expect(account.getByRole('button', { name: 'Show account email' })).toHaveClass(/pv-blur/);
});
