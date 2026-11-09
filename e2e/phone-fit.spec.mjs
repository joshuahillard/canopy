// The phone layout fills the screen at Android and iPhone sizes: the bottom bar sits on the bottom edge, nothing is cut off.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/phone-fit.spec.mjs --reporter=line
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

let dir, server, base;
test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-phone-fit-'));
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

for (const [name, width, height] of [['Android', 412, 915], ['iPhone', 440, 956]]) {
  test(`${name} ${width}x${height}: the app fills the screen and the bottom bar sits at the bottom`, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, colorScheme: 'dark' });
    await page.goto(base);
    const bar = page.getByRole('navigation', { name: 'Phone' });
    await expect(bar).toBeVisible();
    const app = await page.locator('.aw-app').boundingBox();
    expect(app.height).toBe(height);
    const b = await bar.boundingBox();
    expect(height - (b.y + b.height)).toBeLessThanOrEqual(16);
    expect(await page.evaluate(() => document.scrollingElement.scrollHeight)).toBe(height);
    await page.screenshot({ path: path.join(os.tmpdir(), 'agent-scratch', `phone-fit-${name}.png`) });
    await page.close();
  });
}
