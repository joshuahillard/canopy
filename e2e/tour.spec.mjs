// The first-run tour ring stays on its target. Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/tour.spec.mjs --reporter=line
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

let dir, server, base;
test.use({ viewport: { width: 1024, height: 720 } });
test.setTimeout(60_000);

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-tour-'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/setup`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ setupDone: true }) });
});
test.afterAll(async () => {
  await server.flush();
  server.closeClients();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

for (const bar of [false, true]) {
  test(`the ring sits on each step target ${bar ? 'with' : 'without'} the desktop title bar`, async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
    if (bar) await page.addInitScript(() => { window.__TAURI_INTERNALS__ = { invoke: async (c) => (c.endsWith('is_maximized') ? false : undefined) }; });
    await page.goto(base);
    const tour = page.getByRole('region', { name: 'Canopy tour' });
    await expect(tour).toBeVisible();
    await page.waitForTimeout(1000);
    const targets = ['.aw-list:not(.aw-list-drawer), .aw-tabbar-list-btn', '.aw-nav button[title="Search"]', '#main'];
    for (let i = 0; i < targets.length; i++) {
      const ring = await page.locator('.aw-tour-ring').boundingBox();
      const all = await page.locator(targets[i]).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0).map((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height })));
      const t = all[0];
      expect(ring, `ring on step ${i + 1}`).toBeTruthy();
      for (const k of ['x', 'y', 'width', 'height']) {
        // the ring is inset 4 px on each side of the target
        const want = k === 'x' || k === 'y' ? t[k] + 4 : t[k] - 8;
        expect(Math.abs(ring[k] - want), `step ${i + 1} ${k}: ring ${ring[k]} target ${want}`).toBeLessThanOrEqual(8);
      }
      if (i === 0 && bar) {
        fs.mkdirSync(path.join(os.tmpdir(), 'batch3-verify'), { recursive: true });
        await page.screenshot({ path: path.join(os.tmpdir(), 'batch3-verify', 'fix-tour.png') });
      }
      if (i < targets.length - 1) { await tour.getByRole('button', { name: 'Next' }).click(); await page.waitForTimeout(500); }
    }
  });
}
