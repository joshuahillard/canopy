// Settings > Appearance Glass to solid slider.
//   web/node_modules/.bin/playwright test e2e/glass.spec.mjs --reporter=line
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

let dir, server, base;
test.use({ viewport: { width: 1400, height: 1000 } });

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-glass-'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  server.closeClients();
  const closed = new Promise((r) => server.close(r));
  server.closeAllConnections();
  await closed;
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the Glass to solid slider sets the root property, turns blur off at Solid, and survives a reload', async ({ page }) => {
  await page.goto(`${base}/?view=settings&section=appearance`);
  const slider = page.getByRole('slider', { name: 'Glass to solid' });
  const root = () => page.evaluate(() => ({ s: getComputedStyle(document.documentElement).getPropertyValue('--cg-strength').trim(), solid: document.documentElement.classList.contains('cg-solid') }));
  await expect(slider).toHaveValue('0');
  await expect(page.locator('output')).toHaveText('Glass');
  await slider.focus();
  await page.keyboard.press('End');
  await expect(slider).toHaveValue('100');
  await expect(page.locator('output')).toHaveText('Solid');
  expect(await root()).toEqual({ s: '0', solid: true });
  await page.keyboard.press('Home');
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue('50');
  await expect(page.locator('output')).toHaveText('50%');
  expect(await root()).toEqual({ s: '0.5', solid: false });
  await page.reload();
  await expect(page.getByRole('slider', { name: 'Glass to solid' })).toHaveValue('50');
  expect(await root()).toEqual({ s: '0.5', solid: false });
});

test('the Settings sheet grows on a wide screen and the rail opens without a focus ring', async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1440 });
  await page.goto(`${base}/?view=settings&section=data`);
  const shell = page.locator('.st-shell');
  await expect(shell).toBeVisible();
  const box = await shell.boundingBox();
  expect(box.width).toBeGreaterThan(1200);
  expect(box.height).toBeLessThanOrEqual(1100);
  const outline = await page.getByRole('tab', { selected: true }).evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).toBe('none');
});

test('the Agents panel and chat bar get backdrop blur at default and none at Solid', async ({ page }) => {
  await page.goto(`${base}/`);
  await page.evaluate(() => {
    for (const c of ['aw-agents', 'aw-chat-head']) { const el = document.createElement('div'); el.className = c; el.id = `probe-${c}`; document.body.append(el); }
  });
  const filters = () => page.evaluate(() => ['aw-agents', 'aw-chat-head'].map((c) => getComputedStyle(document.getElementById(`probe-${c}`)).backdropFilter));
  for (const f of await filters()) expect(f).not.toBe('none');
  await page.evaluate(() => document.documentElement.classList.add('cg-solid'));
  for (const f of await filters()) expect(f).toBe('none');
});
