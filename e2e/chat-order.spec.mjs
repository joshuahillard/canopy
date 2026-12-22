// The chat list shows the most recent activity first, and new activity on an older chat moves it to the top. Also: the Filter chats button shows in the docked list and the drawer.
//   cd web && npm run build, then from the repo root: web/node_modules/.bin/playwright test e2e/chat-order.spec.mjs --reporter=line
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
let dir, server, base;
test.describe.configure({ mode: 'serial' });
test.setTimeout(60_000);

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ids = ['order-a', 'order-b', 'order-c'];

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-order-'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const id of ids) {
    await hook('UserPromptSubmit', { session_id: id, cwd: `C:/work/${id}`, prompt: `Chat ${id}` });
    await wait(1100);
  }
});

test.afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

const order = (page) => page.locator('[data-chat]').evaluateAll((els) => els.map((e) => e.getAttribute('data-chat').split(':').pop()));

// These chats come in through hooks, as terminal chats do, so Recents shows them only with the Everywhere filter.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('canopy.chatFilter', JSON.stringify({ everywhere: true }))));

test('the list is newest first, and activity on an older chat moves it to the top', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`${base}/?view=home`);
  await expect(page.locator('[data-chat]').first()).toBeVisible({ timeout: 20_000 });
  const newest = [...ids].reverse();
  await expect.poll(() => order(page), { timeout: 20_000 }).toEqual(newest);
  await hook('UserPromptSubmit', { session_id: 'order-a', cwd: 'C:/work/order-a', prompt: 'Back to the oldest' });
  await expect.poll(() => order(page), { timeout: 10_000 }).toEqual(['order-a', 'order-c', 'order-b']);
});

for (const [name, width, mac] of [['docked', 1600, false], ['docked on Mac', 1600, true], ['narrow', 1024, false]]) {
  test(`Filter chats sits in the Recents header and opens its menu (${name})`, async ({ page }) => {
    await page.addInitScript((isMac) => {
      if (isMac) Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' });
    }, mac);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base);
    const filter = page.getByRole('button', { name: 'Filter chats' });
    await expect(filter).toBeVisible();
    const f = await filter.boundingBox();
    const h = await page.locator('[data-nav-recents] .aw-nav-recents').boundingBox();
    expect(f.height).toBeGreaterThan(0);
    expect(f.y).toBeGreaterThanOrEqual(h.y - 1);
    expect(f.y + f.height).toBeLessThanOrEqual(h.y + h.height + 1);
    await expect(page.getByRole('searchbox', { name: 'Search conversations' })).toHaveCount(0);
    await filter.click();
    const menu = page.getByRole('menu', { name: 'Filter chats' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitemcheckbox', { name: 'Idle' }).click();
    await expect(filter).toHaveAttribute('aria-label', 'Filter chats, 2 on'); // the stage just picked plus Everywhere
    await expect(filter.getByText('2', { exact: true })).toBeVisible();
  });
}

test('a working chat row shows the busy dot; idle rows do not', async ({ page }) => {
  await hook('UserPromptSubmit', { session_id: 'order-x', cwd: 'C:/work/order-x', prompt: 'Keep working too' });
  await hook('PreToolUse', { session_id: 'order-x', cwd: 'C:/work/order-x', tool_name: 'Bash', tool_input: { command: 'sleep 600' }, tool_use_id: 'tu-x' });
  await hook('Stop', { session_id: 'order-b', cwd: 'C:/work/order-b', last_assistant_message: 'Done.' });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(base);
  const working = page.locator(`button[data-chat="${HOST}:order-x"]`);
  await expect(working.locator('.cn-dot.is-busy')).toHaveCount(1);
  const idle = page.locator(`button[data-chat="${HOST}:order-b"]`);
  await expect(idle).toBeVisible();
  await expect(idle.locator('.cn-dot.is-busy')).toHaveCount(0);
});
