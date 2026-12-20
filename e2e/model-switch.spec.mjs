// Josh 2026-12-20: switching Opus to Fable started a whole new chat. A model from the same engine switches in place.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server/server.mjs';

const expect = baseExpect.configure({ timeout: 20_000 });
const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../server/fixtures/fake-claude.mjs');
let dir, server, base;
test.use({ viewport: { width: 1712, height: 1000 } });

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-model-'));
  fs.mkdirSync(path.join(dir, 'work'));
  server = createServer({ dataDir: path.join(dir, 'data'), sessionsDir: path.join(dir, 'sessions'), claudeCommand: [process.execPath, FAKE] });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  server.closeClients();
  await server.sessions.shutdown?.();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('picking another Claude model in an open chat keeps the same chat', async ({ page }) => {
  await page.goto(base);
  await page.getByRole('combobox', { name: 'Folder' }).fill(path.join(dir, 'work'));
  await page.getByLabel('First prompt').fill('hello');
  await page.getByLabel('Send').click();
  await expect(page.getByLabel('Message Canopy')).toBeVisible({ timeout: 45_000 });
  const chatUrl = page.url();
  await page.getByRole('button', { name: /^Model: / }).click();
  const [patch] = await Promise.all([
    page.waitForRequest((r) => r.method() === 'PATCH' && r.url().includes('/api/sessions/')),
    page.getByRole('dialog', { name: 'Choose a model' }).getByRole('option', { name: /Sonnet 5\.5/ }).click(),
  ]);
  expect(patch.postDataJSON()).toEqual({ model: 'claude-sonnet-5-5' });
  await expect(page.getByRole('heading', { name: 'Switch and continue in a new chat?' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Model: Sonnet 5.5' })).toBeVisible();
  expect(page.url()).toBe(chatUrl);
  expect(server.sessions.list()).toHaveLength(1);
});
