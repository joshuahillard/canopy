// Desktop title bar shows only inside the Tauri app; the chat list column never shrinks below its minimum.
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

let dir, server, base;

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-titlebar-'));
  fs.mkdirSync(path.join(dir, 'events'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('browser build has no title bar', async ({ page }) => {
  await page.goto(base);
  await expect(page.locator('.aw-app')).toBeVisible();
  await expect(page.locator('.aw-titlebar')).toHaveCount(0);
});

const desktop = (page, mac = false) => page.addInitScript((isMac) => {
  window.__calls = [];
  if (isMac) Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' });
  window.__TAURI_INTERNALS__ = { invoke: async (cmd) => { window.__calls.push(cmd); return cmd.endsWith('is_maximized') ? false : undefined; } };
}, mac);

test('desktop controls sit in the shared top row with no strip of their own', async ({ page }) => {
  await desktop(page);
  await page.goto(base);
  const bar = page.locator('.aw-titlebar');
  await expect(bar).toBeVisible();
  for (const name of ['Minimize', 'Maximize', 'Close']) await expect(bar.getByRole('button', { name })).toBeVisible();
  await bar.getByRole('button', { name: 'Minimize' }).click();
  await bar.getByRole('button', { name: 'Maximize' }).click();
  await bar.getByRole('button', { name: 'Close' }).click();
  const calls = await page.evaluate(() => window.__calls);
  expect(calls).toEqual(expect.arrayContaining(['plugin:window|minimize', 'plugin:window|toggle_maximize', 'plugin:window|close']));
  const box = await bar.boundingBox();
  const head = await page.locator('.aw-nav-head').first().boundingBox();
  const vw = page.viewportSize().width;
  expect(box.y).toBe(0);
  expect(box.height).toBe(head.height);
  expect(box.x + box.width).toBeCloseTo(vw, 0);
  expect((await page.locator('.aw-app').boundingBox()).y).toBe(0);
  expect(await bar.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
});

test('blank space in the top row drags and double-click maximizes; tabs do not', async ({ page }) => {
  await desktop(page);
  await page.goto(base);
  const head = page.locator('.aw-list-head').first();
  await expect(head).toBeVisible();
  const b = await head.boundingBox();
  await page.mouse.move(b.x + b.width - 3, b.y + 22);
  await page.mouse.down(); await page.mouse.up();
  expect(await page.evaluate(() => window.__calls)).toContain('plugin:window|start_dragging');
  await page.mouse.dblclick(b.x + b.width - 3, b.y + 22);
  expect(await page.evaluate(() => window.__calls)).toContain('plugin:window|toggle_maximize');
  const before = (await page.evaluate(() => window.__calls)).length;
  await page.mouse.click(b.x + 100, b.y + 200);
  await page.mouse.dblclick(b.x + 100, b.y + 200);
  expect((await page.evaluate(() => window.__calls)).length).toBe(before);
});

test('macOS keeps the traffic lights clear and draws no controls', async ({ page }) => {
  await desktop(page, true);
  await page.goto(base);
  await expect(page.locator('.aw-app')).toBeVisible();
  await expect(page.locator('.aw-titlebar')).toHaveCount(0);
  expect(await page.locator('.aw-nav-head').first().evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft))).toBeGreaterThanOrEqual(80);
});

test('top row heads share one height and baseline', async ({ page }) => {
  await desktop(page);
  await page.goto(base);
  const h = async (sel) => page.locator(sel).first().boundingBox();
  const nav = await h('.aw-nav-head'), list = await h('.aw-list-head');
  expect(nav.y).toBe(0); expect(list.y).toBe(0); expect(nav.height).toBe(list.height);
});

test('chat list keeps its minimum width at 1024 px, even with a small saved width', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.addInitScript(() => localStorage.setItem('canopy.layout.v3', JSON.stringify({ list: 200, listOpen: true })));
  await page.goto(base);
  const list = page.locator('.aw-list').first();
  await expect(list).toBeVisible();
  expect((await list.boundingBox()).width).toBeGreaterThanOrEqual(279);
  const head = page.locator('.aw-list-head').first();
  const overflow = await head.evaluate((el) => [...el.querySelectorAll('*')].some((c) => c.getBoundingClientRect().right > el.getBoundingClientRect().right + 0.5));
  expect(overflow).toBe(false);
});
