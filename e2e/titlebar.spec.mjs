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
  Object.defineProperty(navigator, 'platform', { get: () => (isMac ? 'MacIntel' : 'Win32') });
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

test('blank space in the top row drags and double-click maximizes; the nav body does not', async ({ page }) => {
  await desktop(page);
  await page.goto(base);
  const head = page.locator('.aw-nav-head').first();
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
  // New chat opens the column under the lights; nothing clickable sits in the lights zone.
  const first = await page.locator('[data-nav-id="new-chat"]').boundingBox();
  expect(first.y).toBeGreaterThanOrEqual(44);
  const hit = await page.evaluate(() => [...document.querySelectorAll('.aw-nav button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.top < 44 && r.left < 80; }).length);
  expect(hit).toBe(0);
});

test('the nav head sits at the top and is one shell head tall', async ({ page }) => {
  await desktop(page);
  await page.goto(base);
  const nav = await page.locator('.aw-nav-head').first().boundingBox();
  expect(nav.y).toBe(0); expect(nav.height).toBe(44);
});

test('the one nav column keeps its width at 1024 px, even with a small saved width', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.addInitScript(() => localStorage.setItem('canopy.layout.v4', JSON.stringify({ nav: 100 })));
  await page.goto(base);
  const nav = page.locator('.aw-nav').first();
  await expect(nav).toBeVisible();
  expect((await nav.boundingBox()).width).toBeGreaterThanOrEqual(259);
  const head = page.locator('.aw-nav-head').first();
  const overflow = await head.evaluate((el) => [...el.querySelectorAll('*')].some((c) => c.getBoundingClientRect().right > el.getBoundingClientRect().right + 0.5));
  expect(overflow).toBe(false);
});

test('Windows controls: no button outside the title bar overlaps it with the Canopy panel docked', async ({ page }) => {
  for (const [event, body] of [['UserPromptSubmit', { prompt: 'Overlap chat' }], ['Stop', { last_assistant_message: 'Done.' }]]) {
    await fetch(`${base}/hooks/${event}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': 'WIN-PC' }, body: JSON.stringify({ session_id: 'win-a', cwd: 'C:/work/demo', ...body }) });
  }
  await server.flush();
  await desktop(page);
  await page.addInitScript(() => localStorage.setItem('canopy.panel', '1'));
  await page.setViewportSize({ width: 1800, height: 1000 });
  await page.goto(`${base}/?chat=${encodeURIComponent('WIN-PC:win-a')}`);
  await expect(page.locator('.aw-titlebar')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Collapse Canopy' })).toBeVisible();
  await page.waitForTimeout(700);
  const hits = await page.evaluate(() => {
    const bar = document.querySelector('.aw-titlebar').getBoundingClientRect();
    return [...document.querySelectorAll('button')].filter((b) => {
      if (b.closest('.aw-titlebar')) return false;
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.left < bar.right && r.right > bar.left && r.top < bar.bottom && r.bottom > bar.top;
    }).map((b) => b.getAttribute('aria-label') || b.textContent);
  });
  expect(hits).toEqual([]);
});

// Lights occupy x 0..80 of the top 44 px. With the nav shown, no nav button sits there (the logo has its own row below);
// otherwise the first row content starts at x >= 80.
const MAC_LAYOUTS = [
  ['full nav', { navOpen: true, navCollapsed: false, navPinned: true }],
  ['compact nav', { navOpen: true, navCollapsed: true }],
  ['nav hidden', { navOpen: false }],
];
for (const [name, layout] of MAC_LAYOUTS) {
  test(`macOS traffic-light area: ${name}`, async ({ page }) => {
    for (const [event, body] of [['UserPromptSubmit', { prompt: 'First chat' }], ['Stop', { last_assistant_message: 'Done.' }]]) {
      await fetch(`${base}/hooks/${event}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': 'MAC-PC' }, body: JSON.stringify({ session_id: 'mac-a', cwd: 'C:/work/demo', ...body }) });
    }
    await server.flush();
    await desktop(page, true);
    await page.addInitScript((l) => localStorage.setItem('canopy.layout.v4', JSON.stringify(l)), layout);
    await page.setViewportSize({ width: 1712, height: 1000 });
    await page.goto(`${base}/?chat=${encodeURIComponent('MAC-PC:mac-a')}`);
    await expect(page.locator('.aw-app')).toBeVisible();
    await expect(page.locator('.aw-tabbar')).toHaveCount(0);
    await page.waitForTimeout(700);
    const m = await page.evaluate(() => {
      const shown = (sel) => { const el = document.querySelector(sel); return !!el && !el.hasAttribute('inert') && el.getBoundingClientRect().width > 0; };
      const nav = shown('.aw-nav'), list = false;
      const x = (sel) => { const el = document.querySelector(sel); return el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft); };
      const compact = nav && document.querySelector('.aw-nav').classList.contains('is-compact');
      const row = nav && !compact ? x('.aw-nav-head') : null;
      const rail = document.querySelector('.aw-reopen-btn')?.getBoundingClientRect().left;
      return { nav, compact, list, row, rail };
    });
    if (m.nav) {
      const hit = await page.evaluate(() => [...document.querySelectorAll('.aw-nav button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.top < 44 && r.left < 80; }).length);
      expect(hit).toBe(0);
    }
    if (m.nav && !m.compact) { /* full nav: checked above, nothing clickable under the lights */ }
    else if (m.list) expect(m.row).toBeGreaterThanOrEqual(80);
    else if (m.nav) { /* compact rail: checked above, nothing clickable under the lights */ }
    else expect(m.rail).toBeGreaterThanOrEqual(80);
  });
}
