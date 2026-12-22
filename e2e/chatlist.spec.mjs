// The chats live in the one nav column (nested under their projects); the list is one Tab stop with arrow-key movement.
//   cd web && npm run build, then from the repo root: web/node_modules/.bin/playwright test e2e/chatlist.spec.mjs --reporter=line
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
const N = 300;
let dir, server, base;
const saved = {};
test.describe.configure({ timeout: 120_000 });
test.setTimeout(120_000);

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-chatlist-'));
  for (const [k, v] of Object.entries({
    CLAUDE_PROJECTS: path.join(dir, 'claude'), CODEX_SESSIONS: path.join(dir, 'codex'),
    CANOPY_USAGE_CACHE: path.join(dir, 'usage-cache.json'), CANOPY_CONFIG: path.join(dir, 'canopy.json'),
  })) { saved[k] = process.env[k]; process.env[k] = v; }
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (let i = 0; i < N; i += 20) {
    await Promise.all(Array.from({ length: Math.min(20, N - i) }, (_, k) => {
      const id = `c${String(i + k).padStart(3, '0')}`;
      return hook('UserPromptSubmit', { session_id: id, cwd: `C:/work/${id}`, prompt: `Chat ${id}` });
    }));
  }
});

test.afterAll(async () => {
  await new Promise((r) => server.close(r));
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  fs.rmSync(dir, { recursive: true, force: true });
});

const list = (page) => page.locator('nav[aria-label="Canopy"]');
const batchOf = (key) => Math.floor(Number(key.split(':').pop().slice(1)) / 20);
const rowCount = (page) => page.locator('nav[aria-label="Canopy"] [data-chat]').count();

// These chats come in through hooks, as terminal chats do, so Recents shows them only with the Everywhere filter.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('canopy.chatFilter', JSON.stringify({ everywhere: true }))));

test('300 chats window in the one column, and the oldest is reachable by scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(base);
  await expect(page.locator('[data-chat]').first()).toBeVisible({ timeout: 30_000 });
  const rows = await rowCount(page);
  const nodes = await list(page).evaluate((el) => el.querySelectorAll('*').length);
  console.log(`chat rows mounted ${rows}, DOM nodes under the list ${nodes}`);
  expect(rows).toBeGreaterThan(5);
  expect(rows, 'a long list is windowed: only the rows near the viewport mount').toBeLessThan(N);
  const first = await page.locator('[data-chat]').first().getAttribute('data-chat');
  expect(batchOf(first)).toBe(N / 20 - 1);
  const scroller = page.locator('nav[aria-label="Canopy"] .aw-nav-scroll');
  await scroller.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect.poll(async () => batchOf(await page.locator('[data-chat]').last().getAttribute('data-chat'))).toBe(0);
});

test('the list is one Tab stop; arrows, Home and End move between rows', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(base);
  await expect(page.locator('[data-chat]').first()).toBeVisible({ timeout: 30_000 });
  const tabbable = page.locator('nav[aria-label="Canopy"] [data-chat][tabindex="0"]');
  await expect(tabbable).toHaveCount(1);
  await expect(page.locator('nav[aria-label="Canopy"] [data-more][tabindex="0"]')).toHaveCount(0);
  const stops = await list(page).evaluate((el) => [...el.querySelectorAll('[data-chat],[data-more]')].filter((e) => e.tabIndex >= 0).length);
  expect(stops).toBe(1);
  // index.html sends the very first Tab to the skip link, so spend it before focusing the list.
  await page.keyboard.press('Tab');
  await tabbable.focus();
  await expect(page.locator('[data-chat]:focus')).toHaveCount(1);
  const start = await page.locator('[data-chat]:focus').getAttribute('data-chat');
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-chat]:focus')).toHaveCount(0);
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('[data-chat]:focus')).toHaveAttribute('data-chat', start);
  await page.keyboard.press('ArrowDown');
  const second = await page.locator('[data-chat]:focus').getAttribute('data-chat');
  expect(second).not.toBe(start);
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('[data-chat]:focus')).toHaveAttribute('data-chat', start);
  await page.keyboard.press('End');
  await expect(page.locator('[data-chat]:focus')).toHaveCount(1);
  expect(batchOf(await page.locator('[data-chat]:focus').getAttribute('data-chat'))).toBe(0);
  await page.keyboard.press('Home');
  await expect(page.locator('[data-chat]:focus')).toHaveAttribute('data-chat', start);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('menu', { name: 'Chat actions' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-chat]:focus, [data-more]:focus')).toHaveCount(1);
});

test('the list is newest first', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(base);
  await expect(page.locator('[data-chat]').first()).toBeVisible({ timeout: 30_000 });
  const ids = await page.locator('[data-chat]').evaluateAll((els) => els.map((e) => e.getAttribute('data-chat').split(':').pop()));
  // Chats were created in batches of 20 in parallel: order within a batch is by time, so the sequence must be non-increasing by batch.
  const batch = ids.map((i) => Math.floor(Number(i.slice(1)) / 20));
  for (let i = 1; i < batch.length; i++) expect(batch[i]).toBeLessThanOrEqual(batch[i - 1]);
});

test('the Search row shows a focus ring for keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(base);
  await page.keyboard.press('Tab');
  await page.locator('[data-nav-id="new-chat"]').focus();
  await page.keyboard.press('Tab');
  const search = page.locator('[data-nav-id="search"]');
  await expect(search).toBeFocused();
  // Buttons draw their ring on ::before (ui/buttons.css).
  const outline = await search.evaluate((el) => getComputedStyle(el, '::before').outlineStyle);
  expect(outline).toBe('solid');
});

test('nav has no Archived or Starred button, and Inbox then New chat returns to the composer with Recents kept', async ({ page }) => {
  await page.setViewportSize({ width: 1712, height: 1000 });
  await page.goto(base);
  await expect(page.locator('[data-chat]').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-nav][title="Archived"], [data-nav][title="Starred"]')).toHaveCount(0);
  await page.locator('[data-nav-id="inbox"]').click();
  await expect(page.locator('[data-nav-id="inbox"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-nav-recents] [data-chat]').first()).toBeVisible();
  await page.locator('[data-nav-id="new-chat"]').click();
  await expect(page.locator('[data-nav-id="new-chat"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-nav-id="inbox"]')).not.toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-nav-recents]').getByText('Recents')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Projects', exact: true })).toBeVisible();
});
