// Cloud agents page against a synthetic /api/cloud-fleet payload: KPIs, charts, latest run, queue, crews, fleet, bottom row, search, and layout checks at both sizes.
// From the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test --config playwright.config.mjs e2e/cloud.spec.mjs --project default
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { minFontSize, noClipping, primaryTextColor } from './layout-checks.mjs';
import { cloudFixture } from './fixtures-cloud.mjs';

let dir, server, base;
test.describe.configure({ mode: 'serial' });
test.setTimeout(60_000);
test.use({ viewport: { width: 1712, height: 1000 }, deviceScaleFactor: 1, colorScheme: 'dark' });

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-cloud-'));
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

const open = async (page, fixture = cloudFixture()) => {
  await page.route('**/api/cloud-fleet', (route) => route.fulfill({ json: fixture }));
  await page.route('**/api/workgraph/attention', (route) => route.fulfill({ json: { count: 0, items: [] } }));
  await page.goto(`${base}/?view=cloud`);
  await expect(page.getByRole('heading', { name: 'Cloud agents', level: 1 })).toBeVisible();
  await expect(page.locator('.cl-kpi').first()).toBeVisible();
  return fixture;
};
const checks = async (page) => {
  expect(await minFontSize(page)).toEqual([]);
  expect(await primaryTextColor(page, ['body', '.nk-page-title', '.cl-t', '.cl-q-i', '.cl-prob-l'])).toEqual([]);
  expect(await noClipping(page, '.cl-page')).toEqual([]);
};

test('kpis, charts, latest run, queue, crews, fleet and bottom row render from the payload', async ({ page }) => {
  const f = await open(page);
  await expect(page.locator('.nk-page-sub')).toContainText(`${f.needs.length} actions need you`);
  await expect(page.locator('.cl-kpi')).toHaveCount(4);
  await expect(page.locator('.cl-kpi').nth(2)).toContainText(String(f.needs.length));
  await expect(page.locator('.cl-ch')).toHaveCount(4);
  await expect(page.locator('.cl-hm-g i')).toHaveCount(7 * 15);
  await expect(page.locator('.cl-run')).toContainText('Latest run');
  await expect(page.locator('.cl-queue .cl-q')).toHaveCount(3);
  await expect(page.locator('.cl-queue .cl-q-i')).toHaveCount(f.needs.length);
  await expect(page.locator('.cl-queue .cl-q-i').getByRole('button', { name: 'Review' })).toHaveCount(f.needs.length);
  await expect(page.locator('.cl-queue .cl-q-i').getByRole('button', { name: 'Review' }).first()).toBeEnabled();
  await expect(page.locator('.cl-crew')).toHaveCount(f.crews.length);
  await expect(page.locator('.cl-fleet tbody tr')).toHaveCount(5);
  await page.getByRole('button', { name: `Show all ${f.agents.length}` }).click();
  await expect(page.locator('.cl-fleet tbody tr')).toHaveCount(f.agents.length);
  await expect(page.locator('.cl-fleet tbody tr').first()).toContainText('Needs you');
  await expect(page.locator('.cl-fleet .cl-spark-sm')).toHaveCount(f.agents.length);
  await expect(page.locator('.cl-bottom .cl-prob')).toHaveCount(f.problems.length + f.handled.length);
  await expect(page.locator('.cl-bottom [data-handled="fixed"]')).toContainText('Retried 2 times, fixed');
  await expect(page.locator('.cl-bottom [data-handled="needs-josh"]')).toContainText('Needs you');
  await expect(page.locator('.cl-bottom .cl-chip')).toContainText('Board hygiene audit · 1 retry');
  await expect(page.locator('.cl-tree-f').first()).toContainText('20 Outputs/Cloud');
  await checks(page);
});

test('search narrows the fleet by agent or crew and clears', async ({ page }) => {
  await open(page);
  const search = page.getByRole('searchbox', { name: 'Search agents or crews' });
  await search.fill('harness');
  await expect(page.locator('.cl-fleet tbody tr')).toHaveCount(3);
  await search.fill('zzz');
  await expect(page.locator('.cl-fleet')).toContainText('No agent matches.');
  await search.fill('');
  await expect(page.locator('.cl-fleet tbody tr')).toHaveCount(5);
});

test('this week switches the chart window; an unread vault shows the note', async ({ page }) => {
  await open(page);
  await page.getByRole('radio', { name: 'Last 14 days' }).click();
  await expect(page.locator('.cl-ch').first()).toContainText('Last 14 days');
  await page.unroute('**/api/cloud-fleet');
  await page.route('**/api/cloud-fleet', (route) => route.fulfill({ json: { ...cloudFixture(), ok: false, note: 'vault not found', agents: [], crews: [], needs: [], runs: [], problems: [], outputs: [] } }));
  await page.goto(`${base}/?view=cloud`);
  await expect(page.locator('.nk-page-sub')).toContainText('Work vault not read');
});

test('with no needs the chart high reads 0', async ({ page }) => {
  await open(page, { ...cloudFixture(), needs: [] });
  await expect(page.locator('.cl-ch').nth(1)).toContainText('7-day high 0');
});

test('layout holds at 2560x1440', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1, colorScheme: 'dark' });
  const page = await ctx.newPage();
  await open(page);
  await checks(page);
  await ctx.close();
});

test('opening Cloud agents from Customers leaves Customers', async ({ page }) => {
  await page.route('**/api/cloud-fleet', (route) => route.fulfill({ json: cloudFixture() }));
  await page.goto(`${base}/?view=customers`);
  const cloud = page.locator('[data-nav-id="cloud"]');
  if (!(await cloud.isVisible())) await page.getByRole('button', { name: 'Apps' }).click();
  await cloud.click();
  await expect(page.getByRole('heading', { name: 'Cloud agents', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/view=cloud/);
});
