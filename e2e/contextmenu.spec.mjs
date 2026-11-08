// Right-click menu end-to-end tests. Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/contextmenu.spec.mjs
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
const A = `${HOST}:cm-a`;
let dir, server, base;
test.describe.configure({ mode: 'serial', retries: 1 });
test.use({ viewport: { width: 1600, height: 900 }, screenshot: 'only-on-failure' });

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-cm-'));
  fs.mkdirSync(path.join(dir, 'events'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const a = { session_id: 'cm-a', cwd: 'C:/work/demo' };
  await hook('UserPromptSubmit', { ...a, prompt: 'Plan the release checklist' });
  await hook('AssistantText', { ...a, text: 'Release checklist done.' });
  await hook('Stop', { ...a, last_assistant_message: 'Release checklist done.' });
});

test.afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('right click a chat tab shows the menu; Escape closes it', async ({ page }) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(A)}`);
  await page.getByRole('tab').first().click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Context menu' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Close', exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Close all tabs' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
});

test('right click on empty space offers New chat and Settings', async ({ page }) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(A)}`);
  await page.getByRole('tab').first().waitFor();
  await page.mouse.click(5, 5, { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Context menu' });
  await expect(menu.getByRole('menuitem', { name: 'New chat' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Settings' })).toBeVisible();
});

test('right click in a text field keeps the browser menu', async ({ page }) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(A)}`);
  await page.getByRole('button', { name: 'Search conversations' }).click();
  const box = page.getByPlaceholder('Search conversations');
  await box.click({ button: 'right' });
  await expect(page.getByRole('menu', { name: 'Context menu' })).toBeHidden();
});
