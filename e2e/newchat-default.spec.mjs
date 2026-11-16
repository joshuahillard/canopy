// New chat is the start view: opens with no chat in the URL, Ctrl+N from anywhere, remembered choices, recent folders.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/newchat-default.spec.mjs --reporter=line
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

let dir, server, base;
test.use({ viewport: { width: 1712, height: 1000 } });
test.setTimeout(60_000);

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-newchat-'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => {
  await server.flush();
  server.closeClients();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the app opens on the new-chat view with the composer focused', async ({ page }) => {
  await page.goto(base);
  await expect(page.getByRole('region', { name: /What should we work on/ })).toBeVisible();
  await expect(page.getByLabel('First prompt')).toBeFocused();
  await page.screenshot({ path: path.join(os.tmpdir(), 'canopy-default', 'start-e2e.png') }).catch(() => {});
});

test('Home stays reachable and ?view=home skips the new-chat view', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await expect(page.getByRole('region', { name: /What should we work on/ })).toHaveCount(0);
  await page.goto(base);
  await page.getByRole('button', { name: 'Canopy home' }).first().click();
  await expect(page.getByRole('region', { name: /What should we work on/ })).toHaveCount(0);
});

test('Ctrl+N and the canopy:new-chat event open the new-chat view from Home', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await expect(page.getByRole('button', { name: 'Canopy home' }).first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+n');
  await expect(page.getByRole('region', { name: /What should we work on/ })).toBeVisible();
  await page.getByRole('button', { name: 'Canopy home' }).first().click();
  await expect(page.getByRole('region', { name: /What should we work on/ })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: { cwd: 'C:/x/y' } })));
  await expect(page.getByRole('combobox', { name: 'Folder' })).toHaveValue('C:/x/y');
});

test('the shortcut sheet lists New chat with Ctrl+N', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await expect(page.getByRole('button', { name: 'Canopy home' }).first()).toBeVisible();
  await page.keyboard.press('Shift+/');
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('New chat');
  await expect(sheet).toContainText(process.platform === 'darwin' ? '⌘N' : 'Ctrl+N');
});

test('the last folder, model and mode come back, and recent folders fill the picker', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('aw.newSession.cwd', 'C:/work/last');
    localStorage.setItem('aw.newSession.mode', 'plan');
    localStorage.setItem('aw.newSession.recent', JSON.stringify(['C:/work/last', 'C:/work/older']));
  });
  await page.goto(base);
  await expect(page.getByRole('combobox', { name: 'Folder' })).toHaveValue('C:/work/last');
  await expect(page.getByRole('button', { name: /permissions/i })).toContainText(/plan/i);
  const options = await page.locator('datalist option').evaluateAll((o) => o.map((x) => x.value));
  expect(options.slice(0, 2)).toEqual(['C:/work/last', 'C:/work/older']);
});

test('the new-chat text box shows no inner ring and the leaf breeze is present and inert', async ({ page }) => {
  await page.goto(base);
  const box = page.getByLabel('First prompt');
  await expect(box).toBeFocused();
  expect(await box.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
  const layer = page.locator('[data-leaf-breeze]');
  await expect(layer).toHaveCount(1);
  expect(await layer.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
  expect(await page.locator('[data-breeze-leaf]').count()).toBeGreaterThan(3);
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle)).not.toBe('none');
});

test('screenshots for review', async ({ page }) => {
  const out = path.join(os.tmpdir(), 'batch3-newsession');
  fs.mkdirSync(out, { recursive: true });
  for (const scheme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(base);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, `${scheme}-a.png`) });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, `${scheme}-b.png`) });
  }
});

test('Enter on a focused engine tab selects the tab and leaves the model picker open', async ({ page }) => {
  await page.goto(base);
  await page.getByRole('button', { name: /^Model:/ }).click();
  const picker = page.getByRole('dialog', { name: 'Choose a model' });
  const tabs = picker.getByRole('tab');
  test.skip((await tabs.count()) < 2, 'needs two engine tabs');
  const other = tabs.nth(1);
  const before = await page.getByRole('button', { name: /^Model:/ }).getAttribute('aria-label');
  await other.focus();
  await page.keyboard.press('Enter');
  await expect(other).toHaveAttribute('aria-selected', 'true');
  await expect(picker).toBeVisible();
  await expect(page.getByRole('button', { name: /^Model:/ })).toHaveAttribute('aria-label', before);
});

test('Escape that ends an IME composition does not cancel the new chat', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await expect(page.getByRole('button', { name: 'Canopy home' }).first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+n');
  const region = page.getByRole('region', { name: /What should we work on/ });
  const prompt = page.getByLabel('First prompt');
  await expect(prompt).toBeFocused();
  await prompt.dispatchEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true });
  await expect(region).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(region).toHaveCount(0);
});

test('Escape that ends an IME composition in the model search does not close the picker', async ({ page }) => {
  await page.goto(base);
  await page.getByRole('button', { name: /^Model:/ }).click();
  const picker = page.getByRole('dialog', { name: 'Choose a model' });
  const search = picker.getByLabel('Search models');
  await expect(search).toBeFocused();
  await search.dispatchEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true });
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
});
