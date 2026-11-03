// The chat list shows the most recent activity first, and new activity on an older chat moves it to the top. Also: the Filter chats button shows in the docked list and the drawer.
//   cd web && npm run build, then from the repo root: web/node_modules/.bin/playwright test e2e/chat-order.spec.mjs --reporter=line
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
let dir, server, base;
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

test('the list is newest first, and activity on an older chat moves it to the top', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(base);
  const newest = [...ids].reverse();
  await expect.poll(() => order(page)).toEqual(newest);
  await hook('UserPromptSubmit', { session_id: 'order-a', cwd: 'C:/work/order-a', prompt: 'Back to the oldest' });
  await expect.poll(() => order(page), { timeout: 10_000 }).toEqual(['order-a', 'order-c', 'order-b']);
});

for (const [name, width, mac] of [['docked', 1600, false], ['docked on Mac', 1600, true], ['narrow', 1024, false], ['drawer', 800, true]]) {
  test(`Filter chats shows next to search and opens its menu (${name})`, async ({ page }) => {
    await page.addInitScript((isMac) => {
      if (isMac) Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' });
    }, mac);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(width < 900 ? `${base}/?chat=${encodeURIComponent(`${HOST}:order-a`)}` : base);
    if (width < 900) await page.getByRole('button', { name: 'Open chat list' }).first().click();
    const filter = page.getByRole('button', { name: 'Filter chats' });
    await expect(filter).toBeVisible();
    const f = await filter.boundingBox();
    const s = await page.getByRole('searchbox', { name: 'Search conversations' }).boundingBox();
    expect(Math.abs((f.y + f.height / 2) - (s.y + s.height / 2))).toBeLessThan(6);
    await filter.click();
    const menu = page.getByRole('menu', { name: 'Filter chats' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitemcheckbox', { name: 'Idle' }).click();
    await expect(filter).toHaveAttribute('aria-label', 'Filter chats, 1 on');
    await expect(filter.getByText('1', { exact: true })).toBeVisible();
  });
}

test.describe('Working card placement', () => {
  test.beforeAll(async () => {
    await hook('UserPromptSubmit', { session_id: 'order-w', cwd: 'C:/work/order-w', prompt: 'Keep working' });
    await hook('PreToolUse', { session_id: 'order-w', cwd: 'C:/work/order-w', tool_name: 'Bash', tool_input: { command: 'sleep 600' }, tool_use_id: 'tu-w' });
  });

  test('nav expanded: the card is in the nav, above Settings, not in the chat list', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto(base);
    const card = page.getByRole('group', { name: 'Chats working' });
    await expect(card).toBeVisible();
    await expect(card.getByText('Working', { exact: true })).toBeVisible();
    await expect(card.getByRole('img', { name: /^\d+ chats? working$/ })).toBeVisible();
    await expect(page.locator('nav[aria-label="Canopy"]').getByRole('group', { name: 'Chats working' })).toHaveCount(1);
    await expect(page.locator('section[aria-label="Chats"]').getByRole('group', { name: 'Chats working' })).toHaveCount(0);
    // Every prompt above is still working, so the card can be taller than its capped nav slot and scroll inside it. The slot is what sits above Settings.
    const c = await card.locator('xpath=ancestor::*[contains(@class,"aw-working-nav")]').boundingBox();
    const s = await page.locator('nav[aria-label="Canopy"]').getByRole('button', { name: 'Settings', exact: true }).boundingBox();
    expect(c.y + c.height).toBeLessThanOrEqual(s.y + 1);
    expect(s.y + s.height).toBeLessThanOrEqual(900);
  });

  test('nav on the icon rail: the card is in the chat list column', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto(base);
    const card = page.getByRole('group', { name: 'Chats working' });
    await expect(card).toBeVisible();
    await expect(page.locator('section[aria-label="Chats"]').getByRole('group', { name: 'Chats working' })).toHaveCount(1);
    await expect(page.locator('nav[aria-label="Canopy"]').getByRole('group', { name: 'Chats working' })).toHaveCount(0);
  });
});

test('a working chat row keeps its model logo; idle rows keep theirs', async ({ page }) => {
  await hook('UserPromptSubmit', { session_id: 'order-x', cwd: 'C:/work/order-x', prompt: 'Keep working too' });
  await hook('PreToolUse', { session_id: 'order-x', cwd: 'C:/work/order-x', tool_name: 'Bash', tool_input: { command: 'sleep 600' }, tool_use_id: 'tu-x' });
  await hook('Stop', { session_id: 'order-b', cwd: 'C:/work/order-b', last_assistant_message: 'Done.' });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(base);
  const working = page.locator(`button[data-chat="${HOST}:order-x"]`);
  await expect(working.locator('[data-row-mark="working"] svg')).toHaveCount(1);
  const idle = page.locator(`button[data-chat="${HOST}:order-b"]`);
  await expect(idle).toBeVisible();
  await expect(idle.locator('[data-row-mark]')).toHaveCount(0);
});
