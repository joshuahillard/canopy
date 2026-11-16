// Mod+Enter sends from New chat and the open-chat composer (session.send).
// Run after `cd web && npm run build`: web/node_modules/.bin/playwright test e2e/session-send.spec.mjs --reporter=line
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server/server.mjs';

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../server/fixtures/fake-claude.mjs');
let dir, server, base, cwd;

test.use({ viewport: { width: 1712, height: 1000 } });
test.setTimeout(120_000);

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-send-'));
  cwd = path.join(dir, 'work');
  fs.mkdirSync(cwd);
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions'), claudeCommand: [process.execPath, FAKE] });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  server.closeClients();
  await server.sessions.shutdown?.();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Mod+Enter sends from New chat and the open-chat composer', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('canopy.seeded', '1'));
  await page.goto(base);
  await expect(page.getByLabel('First prompt')).toBeVisible();
  const folder = page.getByRole('combobox', { name: 'Folder' });
  await folder.fill(cwd.replace(/\\/g, '/'));
  await page.getByLabel('First prompt').fill('Mod+Enter new chat');
  const [create] = await Promise.all([
    page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/sessions'),
    page.keyboard.press('ControlOrMeta+Enter'),
  ]);
  expect(create.postDataJSON().prompt).toBe('Mod+Enter new chat');
  const composer = page.getByLabel('Message Canopy');
  await expect(composer).toBeVisible({ timeout: 45_000 });
  await composer.fill('second via mod enter');
  const [send] = await Promise.all([
    page.waitForRequest((r) => r.method() === 'POST' && /\/api\/sessions\/[^/]+\/send$/.test(new URL(r.url()).pathname)),
    page.keyboard.press('ControlOrMeta+Enter'),
  ]);
  const body = send.postDataJSON();
  expect(body.text ?? body.prompt).toBe('second via mod enter');
});