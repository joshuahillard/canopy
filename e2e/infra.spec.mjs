// Infrastructure page against a synthetic /api/infra payload: red tiles first, the 14-run rail, the red count, and the layout checks.
// From the repo root after `cd web && npm run build`:
//   INFRA_SHOTS=/tmp/agent-scratch/shots web/node_modules/.bin/playwright test --config playwright.config.mjs e2e/infra.spec.mjs --project default
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { minFontSize, noClipping, primaryTextColor } from './layout-checks.mjs';
import { infraFixture } from './fixtures-infra.mjs';

let dir, server, base, fixture;
test.describe.configure({ mode: 'serial' });
test.setTimeout(60_000);
test.use({ viewport: { width: 1712, height: 1000 }, deviceScaleFactor: 1, colorScheme: 'dark' });

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-infra-'));
  fixture = infraFixture();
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

const attention = () => fixture.cards.filter((c) => c.red || c.status === 'late').length;
const open = async (page) => {
  await page.route('**/api/infra', (route) => route.fulfill({ json: fixture }));
  await page.goto(`${base}/?view=infra`);
  await expect(page.getByRole('heading', { name: 'Infrastructure', level: 1 })).toBeVisible();
};
const checks = async (page) => {
  expect(await minFontSize(page)).toEqual([]);
  expect(await primaryTextColor(page, ['body', '.ifr-name', '.ifr-title', '.nk-page-title'])).toEqual([]);
  expect(await noClipping(page, '.ifr-page')).toEqual([]);
};

test('red tiles first, a tile fills the rail with 14 runs', async ({ page }) => {
  await open(page);
  await expect(page.locator('.nk-page-sub')).toContainText(`${attention()} need attention`);
  await expect(page.locator('.nk-page-sub')).toContainText('15 jobs, 3 dashboards, 3 lake sources, 1 dataset');
  await expect(page.getByText('claude.ai routines').first()).toBeVisible();
  const first = await page.locator('.ifr-tile').first().getAttribute('data-card');
  expect(fixture.cards.find((c) => c.id === first).red).toBe(true);
  await expect(page.locator('.ifr-tile')).toHaveCount(fixture.cards.length);
  await checks(page);
  await page.locator('[data-card="job:long-task"]').click();
  const rail = page.getByRole('complementary', { name: 'com.example.long-task details' });
  await expect(rail.locator('.ifr-run')).toHaveCount(14);
  await expect(rail).toContainText('Running now');
  await page.locator('[data-card="dataset:warehouse"]').click();
  await expect(page.locator('aside.ifr-rail .ifr-code')).toContainText('security add-generic-password');
  await expect(page.getByRole('button', { name: 'Copy command' })).toBeVisible();
});

test('the Work graph tab loads the graph and the URL carries the tab', async ({ page }) => {
  await open(page);
  await page.getByRole('radio', { name: 'Work graph' }).click();
  await expect(page.locator('.wg-root')).toBeVisible();
  expect(page.url()).toContain('tab=graph');
  await page.getByRole('radio', { name: 'Systems' }).click();
  await expect(page.locator('.ifr-tile').first()).toBeVisible();
});

const shots = process.env.INFRA_SHOTS;
for (const [w, h] of [[1712, 1000], [2560, 1440]]) {
  test(`screenshot at ${w}`, async ({ page }) => {
    test.skip(!shots, 'set INFRA_SHOTS to a folder');
    fs.mkdirSync(shots, { recursive: true });
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    await expect(page.locator('.ifr-tile').first()).toBeVisible();
    await checks(page);
    await page.screenshot({ path: path.join(shots, `fixture-${w}.png`), fullPage: false });
  });
}
