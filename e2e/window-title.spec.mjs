// document.title tracks the open page: New chat, Settings (archived link), Seasons, and a Canopy.
// Run after `cd web && npm run build`: web/node_modules/.bin/playwright test e2e/window-title.spec.mjs --reporter=line
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
const OTHER = `${HOST}:title-arch`;
let dir, server, base;

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-title-'));
  fs.mkdirSync(path.join(dir, 'events'));
  fs.writeFileSync(path.join(dir, 'cloud-agents.json'), JSON.stringify({
    agents: [{ id: 'garden', name: 'Garden', cwd: 'C:/work/garden', model: 'claude-opus-5-5' }],
  }));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await hook('UserPromptSubmit', { session_id: 'title-arch', cwd: 'C:/work/title', prompt: 'archive me' });
  await hook('Stop', { session_id: 'title-arch', last_assistant_message: 'Done.' });
  await server.flush();
});

test.afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('title follows the page: New chat, Settings, Seasons, Canopy', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('canopy.seeded', '1'); });
  await page.goto(`${base}/?view=home`);
  await expect.poll(() => page.title()).toBe('New chat - Canopy');
  await page.goto(`${base}/?view=archived`);
  await expect.poll(() => page.title()).toBe('Settings - Canopy');
  await page.goto(`${base}/?view=home`);
  await page.locator('[data-nav-id="automations"]').click();
  await expect.poll(() => page.title()).toBe('Seasons - Canopy');
  await page.goto(`${base}/?view=canopy&id=garden`);
  await expect.poll(() => page.title()).toBe('Garden - Canopy');
});