// Home productivity and "Where your time went" end-to-end tests. Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/timeproject.spec.mjs
// Seeds Claude Code transcripts in three folders (two are projects), serves the built app on a free port and writes
// screenshots of Home at 1712 by 1000 to %TEMP%/batch4-dash when DASH_SHOTS=1.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { localName } from '../server/setup.mjs';
import AxeBuilder from '../web/node_modules/@axe-core/playwright/dist/index.mjs';

const expect = baseExpect.configure({ timeout: 10_000 });
let dir, server, base, alpha, beta, loose;
const saved = {};
test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1712, height: 1000 }, colorScheme: 'dark' });

const SHOTS = path.join(os.tmpdir(), 'batch4-dash');
const at = (daysAgo, minute) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(9, minute, 0, 0); return d.toISOString(); };

/** One transcript with an assistant message in each listed minute (minutes after 09:00) on each listed day. */
function transcript(cwd, days, minutes) {
  const lines = [];
  for (const ago of days) for (const m of minutes) {
    lines.push({ type: 'assistant', timestamp: at(ago, m), cwd, message: {
      model: 'claude-sonnet-5-5', id: `msg_${ago}_${m}`, role: 'assistant', content: [{ type: 'text', text: 'ok' }],
      usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    } });
  }
  return lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
}

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-timeproject-'));
  alpha = path.join(dir, 'Alpha');
  beta = path.join(dir, 'Beta');
  loose = path.join(dir, 'Loose');
  for (const p of [alpha, beta, loose, path.join(dir, 'events')]) fs.mkdirSync(p, { recursive: true });
  fs.writeFileSync(path.join(dir, 'canopy.json'), JSON.stringify({ version: 1, user: 'Josh', setupDone: true, machines: [{ name: localName(), label: 'Main-PC', local: true }] }));
  const claude = path.join(dir, 'claude', 'p');
  fs.mkdirSync(claude, { recursive: true });
  fs.mkdirSync(path.join(dir, 'codex'), { recursive: true });
  const cwd = (p) => p.split(path.sep).join('/');
  // Today: Alpha 30 min, Beta 10 min, Loose 5 min. Yesterday: Alpha 20 min.
  fs.writeFileSync(path.join(claude, 'tp-a1.jsonl'), transcript(cwd(path.join(alpha, 'src')), [0], Array.from({ length: 30 }, (_, i) => i)));
  fs.writeFileSync(path.join(claude, 'tp-b1.jsonl'), transcript(cwd(beta), [0], Array.from({ length: 10 }, (_, i) => i + 30)));
  fs.writeFileSync(path.join(claude, 'tp-l1.jsonl'), transcript(cwd(loose), [0], Array.from({ length: 5 }, (_, i) => i + 40)));
  fs.writeFileSync(path.join(claude, 'tp-a0.jsonl'), transcript(cwd(alpha), [1], Array.from({ length: 20 }, (_, i) => i)));
  for (const [k, v] of Object.entries({
    CLAUDE_PROJECTS: path.join(dir, 'claude'),
    CODEX_SESSIONS: path.join(dir, 'codex'),
    CANOPY_USAGE_CACHE: path.join(dir, 'usage-cache.json'),
  })) { saved[k] = process.env[k]; process.env[k] = v; }
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  // The machine's own project is Alpha; Beta is a second project on the same machine.
  const put = await fetch(`${base}/api/projects`, { method: 'PUT', body: JSON.stringify({ id: localName(), name: 'Alpha', folder: alpha, color: 'green' }) });
  expect(put.ok).toBe(true);
  const post = await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Beta', host: localName(), folder: beta, color: 'purple' }) });
  expect(post.ok).toBe(true);
  // Gamma has no chats; the time panel lists it on one line instead of a row.
  const gammaDir = path.join(dir, 'Gamma');
  fs.mkdirSync(gammaDir);
  const gamma = await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Gamma', host: localName(), folder: gammaDir, color: 'blue' }) });
  expect(gamma.ok).toBe(true);
  for (let i = 0; i < 50; i++) {
    const u = await (await fetch(`${base}/api/usage`)).json();
    if (!u.scanning && u.days.length) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  if (process.env.DASH_SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
});

test.afterAll(async () => {
  server.closeClients?.();
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

const range = (page, name) => page.getByRole('radiogroup', { name: 'Range for all widgets' }).getByRole('radio', { name }).click();
const shot = async (page, name) => { if (process.env.DASH_SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

test('the stats page leads with productivity and the time per project and topic', async ({ page }) => {
  await page.goto(`${base}/?view=dashboard`);
  await range(page, 'Today');
  const prod = page.locator('[data-widget="productivity"]');
  await expect(prod.getByRole('group', { name: 'Active time: 45 min' })).toBeVisible();
  await expect(prod.getByRole('group', { name: 'Chats finished: 3' })).toBeVisible();
  await expect(prod.getByRole('group', { name: 'Top project: Alpha' })).toBeVisible();
  await expect(prod.locator('[data-stat="time"] .pr-num')).toHaveText('45 min');
  await expect(prod.locator('[data-stat="time"]')).toContainText('Yesterday 20 min');
  const where = page.locator('[data-widget="timeByProject"]');
  const projects = where.getByRole('list', { name: /time by project/i });
  await expect(projects.locator('li')).toHaveCount(3);
  await expect(projects.locator('li').nth(0)).toContainText('Alpha');
  await expect(projects.locator('li').nth(0)).toContainText('30 min');
  await expect(projects.locator('li').nth(0)).toContainText('67%');
  await expect(projects.locator('li').nth(1)).toContainText('Beta');
  await expect(projects.locator('li').nth(2)).toContainText('No project');
  await expect(where.locator('.tp-idle')).toContainText('No chats: Gamma');
  await expect(where.getByText('No chats', { exact: true })).toHaveCount(0);
  const topics = where.getByRole('list', { name: /time by (folder|topic)/i });
  await expect(where.getByRole('heading', { name: 'By folder' })).toBeVisible();
  await expect(topics.locator('li').first()).toContainText('src');
  // Overview holds the time and productivity widgets and no cost widgets; Cost has its own layout.
  const order = await page.locator('.hm-dash-widget').evaluateAll((els) => els.map((e) => e.getAttribute('data-widget')));
  expect(order).toContain('productivity');
  expect(order).toContain('timeByProject');
  expect(order).not.toContain('costToday');
  await expect(prod.getByRole('button', { name: /^About Productivity/ })).toBeVisible();
  await shot(page, 'home-dark');
});

test('changing the range recounts the numbers and the project list', async ({ page }) => {
  await page.goto(`${base}/?view=dashboard`);
  await range(page, 'Today');
  const time = page.locator('[data-widget="productivity"] [data-stat="time"] .pr-num');
  await expect(time).toHaveText('45 min');
  await range(page, '7 days');
  await expect(time).toHaveText('1 h 05 min');
  await expect(page.locator('[data-widget="productivity"] [data-stat="time"]')).toContainText('New, nothing in previous 7 days');
  const alphaRow = page.locator('[data-widget="timeByProject"]').getByRole('list', { name: /time by project/i }).locator('li').first();
  await expect(alphaRow).toContainText('50 min');
  await range(page, 'Today');
  await expect(time).toHaveText('45 min');
});

test('hovering a project slice or legend row shows time, chats and tokens, and rows are not links', async ({ page }) => {
  await page.goto(`${base}/?view=dashboard`);
  await range(page, 'Today');
  const where = page.locator('[data-widget="timeByProject"]');
  const row = where.getByRole('list', { name: /time by project/i }).locator('.cc-leg-btn').first();
  const tip = where.getByRole('tooltip');
  await expect(tip).toHaveCount(0);
  await expect(row).not.toHaveRole('button');
  // The ring's middle is empty, so point at the top of the ring, where the first slice starts.
  const slice = where.locator('circle[data-slice]').first();
  const box = await slice.boundingBox();
  await slice.hover({ position: { x: box.width / 2 + 3, y: 2 } });
  await expect(tip).toContainText('30 min across 1 chat');
  await page.mouse.move(0, 0);
  await row.hover();
  await expect(tip).toBeVisible();
  await expect(tip).toContainText('30 min across 1 chat');
  await expect(tip).toContainText('36.0K input and output tokens');
  await expect(tip).not.toContainText('Click to show these chats');
  await shot(page, 'home-hover-dark');
});

test('keyboard focus opens the same details', async ({ page }) => {
  await page.goto(`${base}/?view=dashboard`);
  await range(page, 'Today');
  const where = page.locator('[data-widget="timeByProject"]');
  await where.getByRole('list', { name: /time by project/i }).locator('.cc-leg-btn').nth(1).focus();
  await expect(where.getByRole('tooltip')).toContainText('10 min across 1 chat');
});

test('reduced motion shows the final numbers at once', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1712, height: 1000 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(`${base}/?view=dashboard`);
  await page.getByRole('radiogroup', { name: 'Range for all widgets' }).getByRole('radio', { name: 'Today' }).click();
  const time = page.locator('[data-widget="productivity"] [data-stat="time"] .pr-num');
  await expect(time).toHaveText('45 min', { timeout: 1500 });
  await ctx.close();
});

test('Home has no serious axe violations in dark and light, and light is captured', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto(`${base}/?view=dashboard`);
  await range(page, 'Today');
  await expect(page.locator('[data-widget="productivity"] [data-stat="time"] .pr-num')).toHaveText('45 min');
  await page.waitForTimeout(1000);
  const bad = async () => (await new AxeBuilder({ page }).analyze()).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(await bad()).toEqual([]);
  await page.emulateMedia({ colorScheme: 'light' });
  // The theme flips in a matchMedia listener after emulateMedia returns, and text colors then transition. Scan only once
  // the theme is light and no transition is running, so the scan never reads the dark text color on the light background.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.waitForFunction(() => document.getAnimations().filter((a) => a instanceof CSSTransition).every((a) => a.playState === 'finished'), null, { timeout: 10_000 });
  // Axe itself takes about 10 s on a loaded runner, so the retry window must fit at least two scans.
  await expect(async () => expect(await bad()).toEqual([])).toPass({ timeout: 60_000 });
  await shot(page, 'home-light');
});
