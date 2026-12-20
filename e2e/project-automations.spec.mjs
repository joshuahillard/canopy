// A project's automations in the sidebar tree. Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/project-automations.spec.mjs
// Screenshots at Josh's sizes go to %TEMP%/project-automations when SHOTS=1.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { localName } from '../server/setup.mjs';
import { minFontSize, primaryTextColor } from './layout-checks.mjs';

let dir, server, base, folder;
test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1712, height: 1000 }, colorScheme: 'dark' });
const SHOTS = path.join(os.tmpdir(), 'project-automations');

test.beforeAll(async () => {
  // Chats under a temp directory are runs, not chats, so the project folder lives under the repo.
  const scratch = path.join(import.meta.dirname, '..', '.e2e-scratch');
  fs.mkdirSync(scratch, { recursive: true });
  dir = fs.mkdtempSync(path.join(scratch, 'autos-'));
  folder = path.join(dir, 'canopy');
  fs.mkdirSync(folder);
  fs.mkdirSync(path.join(dir, 'events'));
  fs.writeFileSync(path.join(dir, 'canopy.json'), JSON.stringify({ version: 1, user: 'Josh', setupDone: true, machines: [{ name: localName(), label: 'Main-PC', local: true }] }));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const cwd = folder.split(path.sep).join('/');
  await fetch(`${base}/hooks/UserPromptSubmit`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': localName() }, body: JSON.stringify({ session_id: 'pa-1', cwd, prompt: 'Fix the board drag' }) });
  await fetch(`${base}/api/projects`, { method: 'PUT', body: JSON.stringify({ id: localName(), folder }) });
  const trig = { id: 't1', kind: 'time', event: 'schedule', scheduleKind: 'weekly', minute: 0, time: '09:00', dayOfWeek: 5, repo: '', branch: '', actor: '' };
  for (const [name, at, enabled] of [['Weekly recap', folder, true], ['Nightly cleanup', path.join(folder, 'web'), false], ['Elsewhere', dir, true]]) {
    const r = await fetch(`${base}/api/automations`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, prompt: 'Do it', cwd: at, triggers: [trig], enabled, workspace: { mode: 'current' }, missedRunGraceMinutes: 120 }) });
    if (!r.ok) throw new Error(`automation ${name}: ${r.status} ${await r.text()}`);
  }
  await server.flush();
});

test.afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the project switch lists its automations and a row opens that season on the Seasons page', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('canopy.seeded', '1'));
  await page.goto(base);
  const tree = page.locator('.aw-tree').filter({ has: page.getByRole('radio', { name: /^Automations/ }) });
  await expect(tree.getByRole('radio', { name: 'Chats 1' })).toBeVisible();
  await tree.getByRole('radio', { name: 'Automations 2' }).click();
  await expect(tree.getByText('Weekly recap')).toBeVisible();
  await expect(tree.getByText('Every Friday at 09:00 · Paused')).toBeVisible();
  await expect(tree.getByText('Elsewhere')).toHaveCount(0);
  for (const [w, h] of [[1712, 1000], [2560, 1440]]) {
    await page.setViewportSize({ width: w, height: h });
    expect(await minFontSize(page)).toEqual([]);
    expect(await primaryTextColor(page)).toEqual([]);
    if (process.env.SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `tab-${w}x${h}.png`) }); }
  }
  await tree.getByRole('button', { name: /Weekly recap/ }).click();
  await expect(page).toHaveURL(/view=automations/);
  await expect(page).toHaveURL(/id=/);
  await expect(page.getByRole('textbox', { name: /name/i }).first()).toHaveValue('Weekly recap');
  if (process.env.SHOTS) await page.screenshot({ path: path.join(SHOTS, 'opened-2560x1440.png') });
});

test('New season opens the template gallery, then drafts in the project folder', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('canopy.seeded', '1'));
  await page.goto(base);
  const tree = page.locator('.aw-tree').filter({ has: page.getByRole('radio', { name: /^Automations/ }) });
  await tree.getByRole('radio', { name: /^Automations/ }).click();
  await tree.getByRole('button', { name: 'New season' }).click();
  await expect(page.getByRole('heading', { name: 'New season' })).toBeVisible();
  if (process.env.SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'gallery-1712x1000.png') }); }
  await page.getByRole('button', { name: /Start from scratch/ }).click();
  await expect(page.getByText(path.basename(folder)).last()).toBeVisible();
});

test('hover actions pause and enable an automation; there is no Run now in the tree', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('canopy.seeded', '1'));
  await page.goto(base);
  const tree = page.locator('.aw-tree').filter({ has: page.getByRole('radio', { name: /^Automations/ }) });
  await tree.getByRole('radio', { name: /^Automations/ }).click();
  const row = tree.locator('.group').filter({ hasText: 'Nightly cleanup' });
  await row.hover();
  await row.getByRole('button', { name: 'Enable' }).click();
  await expect(row.getByText(/Not run yet/)).toBeVisible();
  await row.hover();
  await row.getByRole('button', { name: 'Pause' }).click();
  await expect(row.getByText(/Paused/)).toBeVisible();
  const recap = tree.locator('.group').filter({ hasText: 'Weekly recap' });
  await recap.hover();
  await expect(recap.getByRole('button', { name: 'Run now' })).toHaveCount(0);
  await expect(recap.getByRole('button', { name: 'Confirm run' })).toHaveCount(0);
  if (process.env.SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'hover-1712x1000.png') }); }
});

test('the last run shows its chat as a link, or says the chat was removed', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('canopy.seeded', '1'));
  await page.route('**/api/automations', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const body = await (await route.fetch()).json();
    const run = { id: 'r1', status: 'done', startedAt: new Date().toISOString(), endedAt: null, error: null, summary: null, needsInput: false };
    body.automations = body.automations.map((a) => (a.name === 'Weekly recap' ? { ...a, lastRun: { ...run, sessionId: 'pa-1', posted: true } }
      : a.name === 'Nightly cleanup' ? { ...a, lastRun: { ...run, sessionId: 'gone-1', posted: false } } : a));
    return route.fulfill({ json: body });
  });
  await page.goto(base);
  const tree = page.locator('.aw-tree').filter({ has: page.getByRole('radio', { name: /^Automations/ }) });
  await tree.getByRole('radio', { name: /^Automations/ }).click();
  await expect(tree.getByRole('button', { name: 'Last run chat' })).toHaveCount(1);
  await expect(tree.getByText('Chat removed')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: path.join(SHOTS, 'last-run-1712x1000.png') });
  await tree.getByRole('button', { name: 'Last run chat' }).click();
  await expect(page.getByText('Fix the board drag').first()).toBeVisible();
});

test('a running run reads Running, never Chat removed; a failed or attention run reads Failed or Needs you', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('canopy.seeded', '1'));
  let status = 'running';
  await page.route('**/api/automations', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const body = await (await route.fetch()).json();
    const run = { id: 'r2', status, startedAt: new Date().toISOString(), endedAt: null, error: null, summary: null, needsInput: false, posted: false, sessionId: 'gone-2' };
    body.automations = body.automations.map((a) => (a.name === 'Weekly recap' ? { ...a, lastRun: run } : a));
    return route.fulfill({ json: body });
  });
  await page.goto(base);
  const tree = page.locator('.aw-tree').filter({ has: page.getByRole('radio', { name: /^Automations/ }) });
  await tree.getByRole('radio', { name: /^Automations/ }).click();
  const recap = tree.locator('.group').filter({ hasText: 'Weekly recap' });
  await expect(recap.getByText(/Running/)).toBeVisible();
  await expect(recap.getByText('Chat removed')).toHaveCount(0);
  for (const [s, word] of [['failed', /Failed/], ['attention', /Needs you/]]) {
    status = s;
    await page.reload();
    await tree.getByRole('radio', { name: /^Automations/ }).click();
    await expect(recap.getByText(word)).toBeVisible();
    await expect(recap.getByText('Chat removed')).toBeVisible();
  }
});
