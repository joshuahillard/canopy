// No tab bar: open chats stay reachable in Recents on every page, and New chat stays in the collapsed rail.
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
let dir, server, base;
test.use({ viewport: { width: 1712, height: 1000 } });

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-tabs-'));
  fs.mkdirSync(path.join(dir, 'events'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [id, prompt] of [['tab-a', 'Plan the quarterly release checklist'], ['tab-b', 'Fix the flaky login test'], ['tab-c', 'Count spare keys']]) {
    await hook('UserPromptSubmit', { session_id: id, cwd: 'C:/work/demo', prompt });
    await hook('Stop', { session_id: id, last_assistant_message: 'Done.' });
  }
  await server.flush();
});

test.afterAll(async () => {
  server.closeClients();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

// These chats come in through hooks, as terminal chats do, so Recents shows them only with the Everywhere filter.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('canopy.chatFilter', JSON.stringify({ everywhere: true }))));

test('there is no tab bar', async ({ page }) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:tab-a`)}`);
  await expect(page.locator('.aw-nav [data-chat]').first()).toBeVisible();
  await expect(page.locator('.aw-tabbar')).toHaveCount(0);
  await expect(page.getByRole('tab')).toHaveCount(0);
});

for (const [name, url] of [['Board', '?view=board'], ['Inbox', '?view=inbox'], ['Seasons', '?view=automations'], ['a new chat', '?view=home']]) {
  test(`open chats stay reachable in Recents on ${name}`, async ({ page }) => {
    await page.goto(`${base}/${url}`);
    const recents = page.locator('[data-nav-recents]');
    await expect(recents).toBeVisible();
    await expect(recents.locator('[data-chat]')).toHaveCount(3);
    await recents.locator('[data-chat]', { hasText: 'Fix the flaky login test' }).click();
    await expect(page).toHaveURL(/chat=/);
    await expect(page.locator('[data-chat][aria-current="page"]')).toContainText('Fix the flaky login test');
  });
}

test('New chat sits in the collapsed rail and opens the composer', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('canopy.layout.v4', JSON.stringify({ navOpen: true, navCollapsed: true })));
  await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:tab-a`)}`);
  const rail = page.locator('.aw-nav.is-compact');
  await expect(rail).toBeVisible();
  const newChat = rail.locator('[data-nav-id="new-chat"]');
  await expect(newChat).toBeVisible();
  await newChat.click();
  await expect(page.getByLabel('First prompt')).toBeVisible();
});
