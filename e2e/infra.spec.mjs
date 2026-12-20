// Infrastructure Systems tab against synthetic /api/infra, /api/infra/card and /api/infra/day payloads: the list and detail pane, actions, cues, filters, keys, URL history, Open log, Work Memory day, layout checks.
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
const extra = { id: 'job:backup-failed', schedule: 'Daily at 3:00', nextRunAt: Date.now() + 3_600_000, plistPath: '/tmp/x.plist',
  stdout: { path: '/tmp/agent-scratch/backup.log', exists: true, lines: ['started', 'copying', 'exit 1'] }, stderr: null };
const day = { date: '2026-12-01', sessions: [{ session: 's1', source: 'claude', repo: 'acme/tools', receipts: 4, commits: 2, firstAt: Date.now() - 7_200_000, lastAt: Date.now() - 3_600_000 }] };
let opened, acted;
const open = async (page, q = '') => {
  opened = []; acted = [];
  await page.route('**/api/infra/action', async (route) => { const b = route.request().postDataJSON(); acted.push(b); await new Promise((r) => setTimeout(r, 300)); return route.fulfill({ json: { ok: true, action: b.action, ...(b.action === 'snooze' ? { snoozedUntil: Date.now() + b.hours * 3_600_000 } : {}) } }); });
  await page.route('**/api/workgraph/attention', (route) => route.fulfill({ json: { count: 0, items: [] } }));
  await page.route('**/api/infra', (route) => route.fulfill({ json: fixture }));
  await page.route('**/api/infra/card?**', (route) => route.fulfill({ json: { ...extra, id: new URL(route.request().url()).searchParams.get('id') } }));
  await page.route('**/api/infra/day?**', (route) => route.fulfill({ json: day }));
  await page.route('**/api/workgraph/graph', (route) => route.fulfill({ json: { kinds: ['note'], nodes: [['Ops/com.example.backup-failed runbook.md', 0, 'Backup runbook']] } }));
  await page.route('**/api/open-path', (route) => { opened.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
  await page.goto(`${base}/?view=infra${q}`);
  await expect(page.getByRole('heading', { name: 'Infrastructure', level: 1 })).toBeVisible();
  await expect(page.locator('[data-card]').first()).toBeVisible();
};
const checks = async (page) => {
  expect(await minFontSize(page)).toEqual([]);
  expect(await primaryTextColor(page, ['body', '.ifr-name', '.ifr-title', '.nk-page-title'])).toEqual([]);
  expect(await noClipping(page, '.ifr-page')).toEqual([]);
};
const param = (page, k) => new URL(page.url()).searchParams.get(k);

test('filters: counts, status and source push history, search replaces, back restores', async ({ page }) => {
  await open(page);
  await expect(page.locator('.nk-page-sub')).toContainText(`${attention()} need attention`);
  await page.getByRole('radio', { name: new RegExp(`^Needs attention ${attention()}$`) }).click();
  await expect(page.locator('[data-card]')).toHaveCount(attention());
  await page.getByRole('group', { name: 'Source' }).getByRole('button', { name: /^launchd/ }).click();
  expect(param(page, 'src')).toBe('launchd');
  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox', { name: 'Search systems' })).toBeFocused();
  await page.keyboard.type('backup');
  await expect(page.locator('[data-card]')).toHaveCount(1);
  await page.goBack();
  expect(param(page, 'src')).toBeNull();
  expect(param(page, 'status')).toBe('attention');
  await page.goBack();
  await expect(page.locator('[data-card]')).toHaveCount(fixture.cards.length);
  await checks(page);
});

test('list and pane: keys move, detail shows schedule, log and notes, Open log posts', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('listbox', { name: 'Systems' })).toBeVisible();
  await page.locator('[data-card="job:backup-failed"]').click();
  expect(param(page, 'card')).toBe('job:backup-failed');
  const pane = page.getByRole('complementary', { name: 'com.example.backup-failed details' });
  await expect(pane).toContainText('Daily at 3:00');
  await expect(pane.locator('.ifr-log')).toContainText('exit 1');
  await expect(pane).toContainText('Backup runbook');
  await expect(pane.locator('.ifr-run')).toHaveCount(14);
  await pane.getByRole('button', { name: 'Open log' }).click();
  await expect.poll(() => opened.length).toBe(1);
  expect(opened[0].href).toContain('backup.log');
  await pane.getByRole('button', { name: 'Open log' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => opened.length).toBe(2);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('j');
  await expect(page.locator('[role=option][aria-selected=true]')).not.toHaveAttribute('data-card', 'job:backup-failed');
  await checks(page);
});

test('paused jobs keep their explanation and repeated run timestamps reconcile on refresh', async ({ page }) => {
  await open(page, '&card=job:backup-failed');
  const card = fixture.cards.find((c) => c.id === 'job:backup-failed');
  const original = { ...card };
  Object.assign(card, { status: 'unknown', red: false, paused: true, detail: 'Paused', runs: [
    { at: 1000, status: 'ok' }, { at: 1000, status: 'running' }, { at: 2000, status: 'ok' },
  ] });
  await page.reload();
  const pane = page.getByRole('complementary', { name: 'com.example.backup-failed details' });
  await expect(pane).toContainText('Paused: the job will not run on its schedule until resumed.');
  await expect(pane).not.toContainText('Never run:');
  await expect(pane.locator('.ifr-run')).toHaveCount(3);
  card.runs.push({ at: 2000, status: 'unknown' });
  await pane.getByRole('button', { name: 'Resume' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Resume' }).click();
  await expect(pane.locator('.ifr-run')).toHaveCount(4);
  await expect(pane.getByRole('heading', { name: 'Last 4 runs', exact: true })).toBeVisible();
  fixture.cards[fixture.cards.indexOf(card)] = original;
});

test('Work Memory bar opens that day', async ({ page }) => {
  await open(page);
  await page.locator('.ifr-bar').last().click();
  expect(param(page, 'day')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByText('acme/tools')).toBeVisible();
});

test('Work Memory day opens even when filters match no system', async ({ page }) => {
  await open(page);
  await page.getByRole('searchbox', { name: 'Search systems' }).fill('zzzz');
  await expect(page.getByText('No systems match')).toBeVisible();
  await page.locator('.ifr-bar').last().click();
  await expect(page.getByRole('complementary', { name: 'Work Memory day' })).toContainText('acme/tools');
});

test('Forest opened from Infrastructure stays open', async ({ page }) => {
  await open(page);
  await page.locator('[data-nav-fold="apps"]').click();
  await page.locator('[data-nav-id="forest"]').click();
  await expect(page.locator('[data-nav-id="forest"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-nav-id="infra"]')).not.toHaveAttribute('aria-current', 'page');
  expect(new URL(page.url()).searchParams.get('view')).toBe('forest');
});

test('the Work graph tab loads the graph and drops the Systems params', async ({ page }) => {
  await open(page, '&status=attention');
  await page.unroute('**/api/workgraph/graph'); // the graph view needs the full server payload, not the related-notes stub
  await page.getByRole('radio', { name: 'Work graph' }).click();
  await expect(page.locator('.wg-root')).toBeVisible();
  expect(param(page, 'tab')).toBe('graph');
  expect(param(page, 'status')).toBeNull();
  await page.goBack();
  expect(param(page, 'status')).toBe('attention');
});

test('Work graph with a note open: / and Escape drive search, Show in Systems is one Back step', async ({ page }) => {
  await open(page);
  await page.unroute('**/api/workgraph/graph');
  const note = 'Ops/com.example.backup-failed runbook.md';
  const graph = { kinds: ['hub', 'output'], nodes: [[note, 0, 'Backup runbook'], ['Out/Plan.md', 1, 'Plan']], links: [[0, 1]],
    start: '2026-12-01', days: 10, act: [], n14: [0, 0], heat: [], commits: {}, generated: '2026-12-10',
    flow: { asks: 0, tickets: 0, shipped: 0, askToTicket: 0, ticketToShipped: 0 } };
  await page.route('**/api/workgraph/graph', (route) => route.fulfill({ json: graph }));
  await page.goto(`${base}/?view=infra&tab=graph&gnote=${encodeURIComponent(note)}`);
  const search = page.getByRole('combobox', { name: 'Search notes' });
  await expect(search).toBeVisible();
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
  await search.fill('zzzz');
  await expect(page.getByRole('status').filter({ hasText: 'No notes match' })).toBeVisible();
  await search.fill('Plan');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await page.waitForTimeout(200);
  expect(param(page, 'gnote')).toBe(note);
  await page.getByRole('button', { name: 'Show in Systems' }).click();
  expect(param(page, 'card')).toBe('job:backup-failed');
  await page.goBack();
  expect(param(page, 'gnote')).toBe(note);
});

test('Related notes load once a vault is set after Systems opened without one', async ({ page }) => {
  await open(page);
  await page.unroute('**/api/workgraph/graph');
  let graph = { needsVault: true };
  await page.route('**/api/workgraph/graph', (route) => route.fulfill({ json: graph }));
  await page.reload();
  await page.locator('[data-card="job:backup-failed"]').click();
  const pane = page.getByRole('complementary', { name: 'com.example.backup-failed details' });
  await expect(pane).toContainText('Daily at 3:00');
  await expect(pane).not.toContainText('Backup runbook');
  graph = { kinds: ['note'], nodes: [['Ops/com.example.backup-failed runbook.md', 0, 'Backup runbook']] };
  await page.locator('[data-card]:not([data-card="job:backup-failed"])').first().click();
  await page.locator('[data-card="job:backup-failed"]').click();
  await expect(pane).toContainText('Backup runbook');
});

test('a Work graph poll with new activity keeps the saved zoom', async ({ page }) => {
  await page.clock.install();
  await open(page);
  await page.unroute('**/api/workgraph/graph');
  const graph = { kinds: ['hub', 'output'], nodes: [['Hub/Roadmap.md', 0, 'Roadmap'], ['Out/Plan.md', 1, 'Plan']], links: [[0, 1]],
    start: '2026-12-01', days: 10, act: [], n14: [0, 0], heat: [], commits: {}, generated: '2026-12-10',
    flow: { asks: 0, tickets: 0, shipped: 0, askToTicket: 0, ticketToShipped: 0 } };
  let polls = 0;
  await page.route('**/api/workgraph/graph', (route) => { polls++; return route.fulfill({ json: graph }); });
  await page.goto(`${base}/?view=infra&tab=graph&gz=2,40,30`);
  await expect(page.locator('.wg-root canvas')).toBeVisible();
  await page.clock.runFor(2_000);
  Object.assign(graph, { act: [[1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3]], n14: [0, 3] });
  const before = polls;
  await page.clock.runFor(60_000);
  await expect.poll(() => polls).toBeGreaterThan(before);
  await page.clock.runFor(2_000);
  // fit() does not write gz, so zoom once: the saved k of 2 becomes 2.8, a refit view would not.
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.clock.runFor(1_000);
  expect(Number(param(page, 'gz').split(',')[0])).toBeCloseTo(2.8, 5);
});

test('actions: Run now confirms inline, Pause confirms in a dialog, Snooze picks hours, all post to the action route', async ({ page }) => {
  await open(page, '&card=job:backup-failed');
  const pane = page.getByRole('complementary', { name: 'com.example.backup-failed details' });
  await pane.getByRole('button', { name: 'Run now' }).click();
  await pane.getByRole('group', { name: 'Confirm Run now' }).getByRole('button', { name: 'Run now' }).click();
  await expect(pane.getByRole('status')).toBeVisible();
  await pane.getByRole('button', { name: 'Pause' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Pause com.example.backup-failed?');
  await checks(page);
  await dialog.getByRole('button', { name: 'Pause' }).click();
  await pane.getByRole('button', { name: 'Snooze' }).click();
  await pane.getByRole('group', { name: 'Snooze for' }).getByRole('button', { name: '4 h', exact: true }).click();
  await expect.poll(() => acted.map((a) => a.action)).toEqual(['run', 'pause', 'snooze']);
  expect(acted[2]).toMatchObject({ id: 'job:backup-failed', hours: 4 });
});

test('cues: failed cards carry the status edge, the nav row and tab show the attention count', async ({ page }) => {
  await open(page);
  await page.locator('[data-nav-fold="apps"]').click();
  await expect(page.locator('[data-card="job:backup-failed"].cue-failed')).toBeVisible();
  await expect(page.getByRole('radio', { name: new RegExp(`^Systems ${attention()}`) })).toBeVisible();
  await expect(page.getByRole('navigation').getByText(String(attention()), { exact: true }).first()).toBeVisible();
});

test('one attention number in the header, the chip and the tab; All is the sum of the chips', async ({ page }) => {
  await open(page);
  const n = attention();
  await expect(page.locator('.nk-page-sub')).toContainText(`${n} need attention`);
  await expect(page.getByRole('radio', { name: new RegExp(`^Needs attention ${n}$`) })).toBeVisible();
  await expect(page.getByRole('radio', { name: new RegExp(`^Systems ${n}$`) })).toBeVisible();
  const count = async (re) => Number((await page.getByRole('radio', { name: re }).innerText()).match(/(\d+)\s*$/)[1]);
  const parts = (await Promise.all([/^Needs attention/, /^Running/, /^OK/, /^Other/].map(async (re) => (await page.getByRole('radio', { name: re }).count() ? count(re) : 0)))).reduce((a, b) => a + b, 0);
  expect(await count(/^All/)).toBe(parts);
  await expect(page.getByRole('radio', { name: /^Other \d+$/ })).toBeVisible();
});

const shots = process.env.INFRA_SHOTS;
for (const [w, h] of [[1712, 1000], [2560, 1440]]) {
  test(`screenshot at ${w}`, async ({ page }) => {
    test.skip(!shots, 'set INFRA_SHOTS to a folder');
    fs.mkdirSync(shots, { recursive: true });
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    await checks(page);
    await page.screenshot({ path: path.join(shots, `fixture-${w}.png`), fullPage: false });
  });
}
