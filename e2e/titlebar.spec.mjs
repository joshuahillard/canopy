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

test('desktop app draws the bar with working controls', async ({ page }) => {
  await page.addInitScript(() => {
    window.__calls = [];
    window.__TAURI_INTERNALS__ = { invoke: async (cmd) => { window.__calls.push(cmd); return cmd.endsWith('is_maximized') ? false : undefined; } };
  });
  await page.goto(base);
  const bar = page.locator('.aw-titlebar');
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute('data-tauri-drag-region', 'true');
  for (const name of ['Minimize', 'Maximize', 'Close']) await expect(bar.getByRole('button', { name })).toBeVisible();
  await bar.getByRole('button', { name: 'Minimize' }).click();
  await bar.getByRole('button', { name: 'Maximize' }).click();
  await bar.getByRole('button', { name: 'Close' }).click();
  const calls = await page.evaluate(() => window.__calls);
  expect(calls).toEqual(expect.arrayContaining(['plugin:window|minimize', 'plugin:window|toggle_maximize', 'plugin:window|close']));
  const box = await bar.boundingBox();
  const close = await bar.getByRole('button', { name: 'Close' }).boundingBox();
  expect(box.y).toBe(0);
  expect(close.x + close.width).toBeCloseTo(box.width, 0);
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
