// Chat tab row: only the open chat is a bubble, and a long title ends in an ellipsis.
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
const LONG = 'Plan the quarterly release checklist and walk every owner through the rollback steps';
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
  for (const [id, prompt] of [['tab-a', LONG], ['tab-b', 'Fix the flaky login test'], ['tab-c', 'Count spare keys']]) {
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

for (const scheme of ['dark', 'light']) {
  test(`only the open tab is a bubble and a long title fades (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    for (const id of ['tab-b', 'tab-c', 'tab-a']) {
      await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:${id}`)}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
    const tabs = page.getByRole('tab');
    await expect(tabs).toHaveCount(3);
    await expect(page.locator('.aw-tab.is-active')).toHaveCount(1);
    await page.waitForTimeout(400);
    const bubble = await tabs.evaluateAll((els) => els.map((e) => ({ active: e.classList.contains('is-active'), bg: getComputedStyle(e, '::before').backgroundColor, edge: getComputedStyle(e, '::before').borderTopColor, edgeStyle: getComputedStyle(e, '::before').borderTopStyle })));
    for (const t of bubble) {
      if (t.active) expect(t.bg).not.toBe('rgba(0, 0, 0, 0)');
      else { expect(t.bg).toBe('rgba(0, 0, 0, 0)'); expect(t.edgeStyle === 'none' || t.edge === 'rgba(0, 0, 0, 0)').toBe(true); }
    }
    const title = page.locator('.aw-tab-title', { hasText: 'Plan the quarterly' });
    expect(await title.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    expect(await title.evaluate((e) => getComputedStyle(e).textOverflow)).toBe('clip');
    expect(await title.evaluate((e) => getComputedStyle(e).maskImage)).not.toBe('none');
    const item = page.locator('.aw-tab-item', { has: title });
    expect((await item.boundingBox()).width).toBeLessThanOrEqual(200);
    expect(await page.locator('.aw-tab', { has: title }).getAttribute('title')).toBe((await title.textContent()).trim());
    expect(await title.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(12);
    await page.locator('.aw-tabbar').screenshot({ path: path.join(os.tmpdir(), 'batch3-tabs', `tabs-${scheme}.png`) });
  });
}

test('the open tab stays fully visible when tabs overflow', async ({ page }) => {
  const ids = ['ov-2', 'ov-3', 'ov-1', 'ov-4', 'ov-5', 'ov-6'];
  for (const id of ids) {
    await hook('UserPromptSubmit', { session_id: id, cwd: 'C:/work/demo', prompt: `${LONG} number ${id}` });
    await hook('Stop', { session_id: id, last_assistant_message: 'Done.' });
  }
  await server.flush();
  for (const id of ids) {
    await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:${id}`)}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
  for (const size of [{ width: 1712, height: 1000 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(700);
    const fit = async () => page.evaluate(() => {
      const a = document.querySelector('.aw-tab.is-active').getBoundingClientRect();
      const s = document.querySelector('.aw-tab-scroll').getBoundingClientRect();
      return a.left >= s.left - 1 && a.right <= s.right + 1;
    });
    await expect.poll(fit, { timeout: 3000 }).toBe(true);
    if (size.width === 1024) {
      fs.mkdirSync(path.join(os.tmpdir(), 'batch3-verify'), { recursive: true });
      await page.locator('.aw-tabbar').screenshot({ path: path.join(os.tmpdir(), 'batch3-verify', 'fix-tabs-1024.png') });
    }
  }
});

test('ten long-titled tabs shrink to one equal width of at most 200px', async ({ page }) => {
  const ids = Array.from({ length: 10 }, (_, i) => `eq-${i}`);
  for (const id of ids) {
    await hook('UserPromptSubmit', { session_id: id, cwd: 'C:/work/demo', prompt: `${LONG} equal ${id}` });
    await hook('Stop', { session_id: id, last_assistant_message: 'Done.' });
  }
  await server.flush();
  await page.setViewportSize({ width: 1600, height: 1000 });
  for (const id of ids) {
    await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:${id}`)}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
  await expect.poll(async () => {
    const widths = await page.locator('.aw-tab-item').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
    if (widths.length < 10) return null;
    if (widths.some((w) => w > 200 || Math.abs(w - widths[0]) > 1)) return null;
    return widths;
  }, { timeout: 15_000 }).not.toBeNull();
});

test('tab close buttons are 24px, inset from the window edge, and clear of caption buttons', async ({ page }) => {
  await page.addInitScript(() => { window.__TAURI_INTERNALS__ = { invoke: async (cmd) => (cmd.endsWith('is_maximized') ? false : undefined) }; });
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:tab-b`)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const vw = 1024;
  const btns = await page.locator('.aw-tb-btn').all();
  const close = page.locator('.aw-tab-close').first();
  await close.waitFor({ state: 'attached' });
  await page.waitForTimeout(700);
  for (const el of await page.locator('.aw-tab-close').all()) {
    const b = await el.boundingBox();
    expect(b.width).toBeGreaterThanOrEqual(24);
    expect(b.height).toBeGreaterThanOrEqual(24);
    expect(b.x).toBeGreaterThanOrEqual(8);
    expect(vw - (b.x + b.width)).toBeGreaterThanOrEqual(8);
    for (const tb of btns) {
      const t = await tb.boundingBox();
      expect(b.x + b.width <= t.x || b.x >= t.x + t.width || b.y + b.height <= t.y || b.y >= t.y + t.height).toBe(true);
    }
  }
});

for (const mac of [false, true]) {
  test(`long titles cap at the tab max width and fade out (${mac ? 'macOS' : 'Windows controls'})`, async ({ page }) => {
    await page.addInitScript((isMac) => {
      if (isMac) Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' });
      window.__TAURI_INTERNALS__ = { invoke: async (cmd) => (cmd.endsWith('is_maximized') ? false : undefined) };
    }, mac);
    await page.setViewportSize({ width: 1712, height: 1000 });
    await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:tab-a`)}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForTimeout(700);
    const tab = page.locator('.aw-tab', { hasText: 'Plan the quarterly' });
    const item = page.locator('.aw-tab-item', { has: tab });
    expect((await item.boundingBox()).width).toBeLessThanOrEqual(200);
    expect(await item.evaluate((e) => getComputedStyle(e).maxWidth)).toBe('200px');
    const title = tab.locator('.aw-tab-title');
    expect(await tab.getAttribute('title')).toBe((await title.textContent()).trim());
    expect(await title.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    expect(await title.evaluate((e) => getComputedStyle(e).textOverflow)).toBe('clip');
    expect(await title.evaluate((e) => getComputedStyle(e).maskImage)).not.toBe('none');
  });
}

test('a working chat shows the Canopy mark in place of the model icon; idle shows a still mark', async ({ page }) => {
  await hook('UserPromptSubmit', { session_id: 'tab-idle', cwd: 'C:/work/demo', prompt: 'Idle finished job' });
  await hook('Stop', { session_id: 'tab-idle', last_assistant_message: 'Done.' });
  await hook('UserPromptSubmit', { session_id: 'tab-work', cwd: 'C:/work/demo', prompt: 'Still running job' });
  await server.flush();
  await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:tab-work`)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:tab-idle`)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:tab-work`)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const working = page.locator('.aw-tab', { hasText: 'Still running job' });
  await expect(working).toHaveAttribute('aria-label', /, working$/);
  await expect(working.locator('svg.aw-tab-mark.cm-bloom')).toHaveCount(1);
  await expect(working.locator('svg:not(.aw-tab-mark)')).toHaveCount(0);
  const idle = page.locator('.aw-tab', { hasText: 'Idle finished job' });
  await expect(idle).toHaveCount(1);
  await expect(idle).not.toHaveAttribute('aria-label', /, working$/);
  await expect(idle.locator('svg.aw-tab-mark.cm-bloom')).toHaveCount(0);
  await expect(idle.locator('svg.aw-tab-mark')).toHaveCount(1);
  await expect(idle.locator('svg')).toHaveCount(1);
});

test('a chat whose status is still working keeps the Canopy mark after recent activity ages out', async ({ page }) => {
  await hook('UserPromptSubmit', { session_id: 'tab-old', cwd: 'C:/work/demo', prompt: 'Long quiet job' });
  await server.flush();
  await page.clock.install({ time: new Date() });
  await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:tab-old`)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const tab = page.locator('.aw-tab', { hasText: 'Long quiet job' });
  await expect(tab.locator('.aw-tab-mark')).toHaveCount(1);
  await page.clock.fastForward('02:00');
  await page.waitForTimeout(300);
  await expect(tab.locator('.aw-tab-mark')).toHaveCount(1);
});

for (const win of [false, true]) {
  test(`overflowing tabs get edge arrows instead of scrolling (${win ? 'desktop controls' : 'browser'})`, async ({ page }) => {
    if (win) await page.addInitScript(() => { Object.defineProperty(navigator, 'platform', { get: () => 'Win32' }); window.__TAURI_INTERNALS__ = { invoke: async (cmd) => (cmd.endsWith('is_maximized') ? false : undefined) }; });
    const ids = Array.from({ length: 24 }, (_, i) => `ar-${i}`);
    for (const id of ids) {
      await hook('UserPromptSubmit', { session_id: id, cwd: 'C:/work/demo', prompt: `${LONG} arrow ${id}` });
      await hook('Stop', { session_id: id, last_assistant_message: 'Done.' });
    }
    await server.flush();
    await page.setViewportSize({ width: 1300, height: 900 });
    for (const id of ids) {
      await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:${id}`)}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
    const left = page.getByRole('button', { name: 'Scroll tabs left' });
    const right = page.getByRole('button', { name: 'Scroll tabs right' });
    await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:${ids[0]}`)}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect.poll(async () => await right.count(), { timeout: 20_000 }).toBe(1);
    await expect(left).toHaveCount(0);
    if (win) {
      const a = await right.boundingBox();
      const t = await page.locator('.aw-titlebar').boundingBox();
      expect(a.x + a.width <= t.x || a.x >= t.x + t.width || a.y + a.height <= t.y || a.y >= t.y + t.height).toBe(true);
    }
    for (let i = 0; i < 20 && await right.count(); i++) { await right.click(); await page.waitForTimeout(450); }
    await expect(right).toHaveCount(0);
    await expect(left).toHaveCount(1);
    await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:${ids[0]}`)}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForTimeout(900);
    const inView = await page.evaluate(() => {
      const a = document.querySelector('.aw-tab.is-active').getBoundingClientRect();
      const s = document.querySelector('.aw-tab-scroll').getBoundingClientRect();
      return a.left >= s.left - 1 && a.right <= s.right + 1;
    });
    expect(inView).toBe(true);
  });
}

test('opening a chat twice, by the list and by its link, leaves one tab', async ({ page }) => {
  await page.setViewportSize({ width: 1712, height: 1000 });
  await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:tab-b`)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const before = await page.getByRole('tab').count();
  await page.locator(`[data-chat="${HOST}:tab-b"]`).click();
  await page.evaluate((k) => window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: k })), `${HOST}:tab-b`);
  await page.waitForTimeout(300);
  await expect(page.getByRole('tab')).toHaveCount(before);
  await expect(page.locator('.aw-tab.is-active')).toHaveCount(1);
});
