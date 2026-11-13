// Settings > Appearance accent swatches: each one stays selected after a reload.
//   web/node_modules/.bin/playwright test e2e/accent.spec.mjs --reporter=line
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

let dir, server, base;
test.use({ viewport: { width: 1400, height: 1000 } });
test.setTimeout(120_000);

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-accent-'));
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

test('every accent swatch sticks and survives a reload', async ({ page }) => {
  await page.goto(`${base}/?view=settings&section=appearance`);
  const group = page.getByRole('radiogroup', { name: 'Accent color' });
  await expect(group).toBeVisible();
  const names = ['Sage', 'Blue', 'Violet', 'Teal', 'Green', 'Amber', 'Rose'];
  const fill = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent-fill').trim());
  const seen = new Set();
  for (const name of names) {
    await group.getByRole('radio', { name }).click();
    await expect(group.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'true');
    const before = await fill();
    await page.reload();
    await expect(group).toBeVisible();
    await expect(group.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'true');
    expect(await fill()).toBe(before);
    seen.add(before);
  }
  expect(seen.size).toBe(names.length);
});
