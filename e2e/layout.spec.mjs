// Layout, clipping, overlap, font-size and contrast checks on the main screens (rule C-8).
// Runs only in the two size projects of playwright.config.mjs (1712x1000, 2560x1440, 1x, dark). From the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test --config playwright.config.mjs --project laptop-1712x1000 --project desktop-2560x1440
// Failures are findings: do not loosen a check to make it pass. Helpers live in layout-checks.mjs for other specs.
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { noHorizontalScroll, noClipping, noOverlap, fitsInside, minFontSize, primaryTextColor } from './layout-checks.mjs';

const HOST = 'TEST-PC';
const N = 65;
const WORKING = `${HOST}:lay-work`;
let dir, server, base;
test.setTimeout(120_000);

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-layout-'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (let i = 0; i < N; i += 20) {
    await Promise.all(Array.from({ length: Math.min(20, N - i) }, (_, k) => {
      const id = `c${String(i + k).padStart(3, '0')}`;
      return hook('UserPromptSubmit', { session_id: id, cwd: `C:/work/proj${(i + k) % 4}`, prompt: `Chat ${id} with a title long enough to need truncating in the list` });
    }));
  }
  // One chat that stays working with a running worker (no SubagentStop).
  const a = { session_id: 'lay-work', cwd: 'C:/work/layout' };
  await hook('UserPromptSubmit', { ...a, prompt: 'Keep working with a worker' });
  await wait(5);
  const prompt = 'Reason: layout test worker\nRun checks.';
  await hook('PreToolUse', { ...a, tool_name: 'Agent', tool_use_id: 'tu-a', tool_input: { prompt, description: 'Layout worker', subagent_type: 'general' } });
  await wait(5);
  await hook('SubagentStart', { ...a, agent_id: 'w1', agent_type: 'general' });
  await wait(5);
  await hook('PreToolUse', { ...a, agent_id: 'w1', agent_type: 'general', tool_name: 'Bash', tool_input: { command: 'echo working' }, tool_use_id: 'tu-w' });
  await wait(5);
  await server.flush();
});

test.afterAll(async () => {
  await server.flush();
  server.closeClients();
  const closed = new Promise((r) => server.close(r));
  server.closeAllConnections();
  await closed;
  fs.rmSync(dir, { recursive: true, force: true });
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('canopy.seeded', '1');
    localStorage.setItem('canopy.settings', JSON.stringify({ theme: 'dark', followWorkers: false }));
  });
});

const settle = (page) => page.waitForTimeout(600);
// A1 removed the tab bar and the Needs you / Working docks: Inbox and the running and waiting dots on Recents rows carry that state.
const REMOVED_CHROME = '.aw-tabbar, [role="tablist"][aria-label="Open chats"], [aria-label="Needs you and working"], [aria-label="Chats working"]';
const noOldChrome = async (page) => expect(page.locator(REMOVED_CHROME)).toHaveCount(0);
const POPOVERS = '.aw-proj-menu, [role="dialog"], [role="menu"]';

/** Checks every screen shares: scroll, font size, color. Soft so each finding is reported. */
async function commonChecks(page) {
  expect.soft(await noHorizontalScroll(page), 'horizontal scroll').toEqual([]);
  expect.soft(await minFontSize(page), 'text under 11.5 px').toEqual([]);
  expect.soft(await primaryTextColor(page), 'primary text dimmer than #e0e0e0').toEqual([]);
}

// These chats come in through hooks, as terminal chats do, so Recents shows them only with the Everywhere filter.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('canopy.chatFilter', JSON.stringify({ everywhere: true }))));

test('Home', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await expect.poll(async () => page.locator('[data-chat]').first().isVisible(), { timeout: 45_000 }).toBe(true); // parallel suite cold start can exceed 20s on the first load
  await settle(page);
  await commonChecks(page);
  expect.soft(await noClipping(page, 'nav[aria-label="Canopy"]'), 'sidebar clipping').toEqual([]);
  await noOldChrome(page);
});

test('chat with workers, running dot on its Recents row', async ({ page }) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(WORKING)}`);
  const row = page.locator(`nav[aria-label="Canopy"] [data-chat="${WORKING}"]`);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row).toHaveAttribute('data-status', 'working');
  await expect(row.locator('.cn-dot.is-busy')).toBeVisible();
  await settle(page);
  await commonChecks(page);
  expect.soft(await noClipping(page, 'nav[aria-label="Canopy"]'), 'sidebar clipping').toEqual([]);
  expect.soft(await noOverlap(page, `[data-chat="${WORKING}"]`, '[data-chat]:not([data-chat="' + WORKING + '"])'), 'working row over other rows').toEqual([]);
  await noOldChrome(page);
});

test('chat list with 60+ rows', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await expect(page.locator('[data-chat]').first()).toBeVisible();
  expect(N).toBeGreaterThan(60);
  await settle(page);
  await commonChecks(page);
  expect.soft(await noClipping(page, 'nav[aria-label="Canopy"]'), 'chat list clipping').toEqual([]);
  expect.soft(await noOverlap(page, '[data-chat]', '[data-chat]'), 'chat rows overlap').toEqual([]);
  await noOldChrome(page);
});

test('Board', async ({ page }) => {
  await page.goto(`${base}/?view=board`);
  await settle(page);
  await commonChecks(page);
  expect.soft(await noClipping(page, '[aria-label="Board view controls"]'), 'board toolbar clipping').toEqual([]);
  await noOldChrome(page);
});

test('Settings', async ({ page }) => {
  await page.goto(`${base}/?view=settings&section=appearance`);
  await settle(page);
  await commonChecks(page);
  expect.soft(await noClipping(page, POPOVERS), 'settings dialog clipping').toEqual([]);
});

test('popovers: New project and Project settings', async ({ page }) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(WORKING)}`);
  await expect(page.locator(`[data-chat="${WORKING}"]`)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  const add = page.getByRole('button', { name: 'New project' });
  test.skip(!(await add.count()), 'New project button not shown (server projects unavailable)');
  await add.click();
  const form = '[aria-label="New project"][role="dialog"]';
  await expect(page.locator(form)).toBeVisible();
  await settle(page);
  // Popovers float over the sidebar rows by design; the Working card they once avoided is gone.
  expect.soft(await noClipping(page, form), 'New project popover clipping').toEqual([]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  const proj = page.locator('button[data-project]').first();
  test.skip(!(await proj.count()), 'no custom project exists to open Project settings');
  await proj.click({ button: 'right' });
  const menu = '[aria-label="Project settings"][role="dialog"]';
  await expect(page.locator(menu)).toBeVisible();
  await settle(page);
  expect.soft(await noClipping(page, menu), 'Project settings popover clipping').toEqual([]);
});

test('Follow workers panel', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('canopy.settings', JSON.stringify({ theme: 'dark', followWorkers: true })));
  await page.goto(`${base}/?chat=${encodeURIComponent(WORKING)}`);
  const panel = page.locator('section[aria-label="Canopy"]');
  await expect(panel).toBeVisible({ timeout: 20_000 });
  await settle(page);
  await commonChecks(page);
  expect.soft(await fitsInside(page, 'svg, [class*="node"], [data-node]', 'section[aria-label="Canopy"]'), 'tree fits its box').toEqual([]);
  expect.soft(await noClipping(page, 'section[aria-label="Canopy"]'), 'Follow panel clipping').toEqual([]);
});

test('there is no separate chat list column: chats sit in the one nav column', async ({ page }) => {
  await page.setViewportSize({ width: 1712, height: 1000 });
  await page.goto(`${base}/?view=home`);
  await expect(page.locator('[data-chat]').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('section[aria-label="Chats"], .aw-list')).toHaveCount(0);
  await expect(page.locator('nav[aria-label="Canopy"] [data-chat]').first()).toBeVisible();
});
