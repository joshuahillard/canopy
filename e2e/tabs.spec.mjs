// Chat tab row: only the open chat is a bubble, and a long title fades out instead of cutting.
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
    const bubble = await tabs.evaluateAll((els) => els.map((e) => ({ active: e.classList.contains('is-active'), bg: getComputedStyle(e, '::before').backgroundColor, edge: getComputedStyle(e, '::before').borderTopColor })));
    for (const t of bubble) {
      if (t.active) expect(t.bg).not.toBe('rgba(0, 0, 0, 0)');
      else { expect(t.bg).toBe('rgba(0, 0, 0, 0)'); expect(t.edge).toBe('rgba(0, 0, 0, 0)'); }
    }
    await expect(page.locator('.aw-tab-title.is-clipped')).toHaveCount(1);
    await expect(page.locator('.aw-tab-title', { hasText: 'Count spare' })).not.toHaveClass(/is-clipped/);
    const title = page.locator('.aw-tab-title', { hasText: 'Plan the quarterly' });
    expect(await title.evaluate((e) => getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage)).toContain('linear-gradient');
    expect(await title.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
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
    expect(await fit()).toBe(true);
    if (size.width === 1024) {
      fs.mkdirSync(path.join(os.tmpdir(), 'batch3-verify'), { recursive: true });
      await page.locator('.aw-tabbar').screenshot({ path: path.join(os.tmpdir(), 'batch3-verify', 'fix-tabs-1024.png') });
    }
  }
});
