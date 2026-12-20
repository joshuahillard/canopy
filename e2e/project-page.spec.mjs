// The project page: clicking a sidebar project opens its own chats, automations, board cards and files, and nothing from another project.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/project-page.spec.mjs
// Screenshots at Josh's sizes go to %TEMP%/project-page when SHOTS=1.
// Three projects: alpha, webapp (a folder inside alpha), and elsewhere (unrelated).
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from '../server/server.mjs';
import { createVault } from '../server/vault.mjs';
import { localName } from '../server/setup.mjs';
import { minFontSize, primaryTextColor } from './layout-checks.mjs';

let dir, server, base, alpha, web, other;
test.describe.configure({ mode: 'serial', timeout: 60_000 });
test.use({ viewport: { width: 1712, height: 1000 }, colorScheme: 'dark' });
const SHOTS = path.join(os.tmpdir(), 'project-page');
const saved = {};
const fwd = (p) => p.split(path.sep).join('/');
const hook = (event, body) => fetch(`${base}/hooks/${event}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': localName() }, body: JSON.stringify(body) });
const board = (title, card) => ['---', `title: ${title}`, `aliases: [${title}]`, 'kanban-plugin: basic', '---', '', '## Doing', '', `- [ ] ${card}`, '', ''].join('\n');

test.beforeAll(async () => {
  // Chats under a temp directory are runs, not chats, so the project folders live under the repo.
  const scratch = path.join(import.meta.dirname, '..', '.e2e-scratch');
  fs.mkdirSync(scratch, { recursive: true });
  dir = fs.mkdtempSync(path.join(scratch, 'ppage-'));
  for (const k of ['CANOPY_DATA_ROOT', 'CANOPY_CONFIG', 'CANOPY_DATA', 'CANOPY_SESSIONS']) saved[k] = process.env[k];
  process.env.CANOPY_DATA_ROOT = dir;
  process.env.CANOPY_CONFIG = path.join(dir, 'canopy.json');
  delete process.env.CANOPY_DATA; delete process.env.CANOPY_SESSIONS;
  alpha = path.join(dir, 'alpha'); web = path.join(alpha, 'web'); other = path.join(dir, 'elsewhere');
  for (const [f, file] of [[alpha, 'alpha-file.txt'], [web, 'web-file.txt'], [other, 'else-file.txt']]) { fs.mkdirSync(f, { recursive: true }); fs.writeFileSync(path.join(f, file), 'x'); }
  // The file list is git's, so alpha and elsewhere are repos; webapp sits inside alpha's repo like a real nested project.
  for (const f of [alpha, other]) execFileSync('git', ['init', '-q'], { cwd: f, windowsHide: true });
  fs.mkdirSync(path.join(dir, 'events'));
  fs.writeFileSync(path.join(dir, 'canopy.json'), JSON.stringify({ version: 1, user: 'Josh', setupDone: true, machines: [{ name: localName(), label: 'Main-PC', local: true }] }));
  const vault = path.join(dir, 'vault');
  fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
  fs.mkdirSync(path.join(vault, 'Canopy', 'Boards', 'Auto'), { recursive: true });
  for (const [name, card] of [['alpha', 'Alpha card'], ['webapp', 'Web card'], ['elsewhere', 'Else card']]) fs.writeFileSync(path.join(vault, 'Canopy', 'Boards', 'Auto', `${name}.md`), board(name, card));
  fs.writeFileSync(path.join(dir, 'vault.json'), JSON.stringify({ path: vault, autoBoards: { enabled: false } }));
  fs.writeFileSync(path.join(dir, 'obsidian.json'), JSON.stringify({ vaults: { a: { path: vault, ts: 1, open: true } } }));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions'), vault: createVault({ configFile: path.join(dir, 'vault.json'), obsidianConfig: path.join(dir, 'obsidian.json') }) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [id, cwd, prompt] of [['pp-a1', alpha, 'Alpha chat one'], ['pp-a2', alpha, 'Alpha chat two'], ['pp-w1', web, 'Webapp only chat'], ['pp-e1', other, 'Elsewhere only chat']]) {
    await hook('UserPromptSubmit', { session_id: id, cwd: fwd(cwd), prompt });
  }
  for (const [name, folder] of [['alpha', alpha], ['webapp', web], ['elsewhere', other]]) {
    const r = await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, host: localName(), folder, color: null }) });
    if (!r.ok) throw new Error(`project ${name}: ${r.status} ${await r.text()}`);
  }
  const trig = { id: 't1', kind: 'time', event: 'schedule', scheduleKind: 'weekly', minute: 0, time: '09:00', dayOfWeek: 5, repo: '', branch: '', actor: '' };
  for (const [name, at] of [['Alpha recap', alpha], ['Web nightly', web], ['Else job', other]]) {
    const r = await fetch(`${base}/api/automations`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, prompt: 'Do it', cwd: at, triggers: [trig], enabled: true, workspace: { mode: 'current' }, missedRunGraceMinutes: 120 }) });
    if (!r.ok) throw new Error(`automation ${name}: ${r.status} ${await r.text()}`);
  }
  await server.flush();
});

test.afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  fs.rmSync(dir, { recursive: true, force: true });
});

const openProject = async (page, name) => {
  await page.locator(`button[title^="${name}:"]`).click();
  await expect(page.getByTestId('project-page').getByRole('heading', { name })).toBeVisible();
};
// The A1 sidebar starts with the Projects fold closed, so the project rows need it open.
const start = async (page) => { await page.addInitScript(() => { localStorage.setItem('canopy.seeded', '1'); localStorage.setItem('canopy.navProjects', '1'); }); await page.goto(base); };
const tab = (page, name) => page.getByTestId('project-page').getByRole('tab', { name }).click();

test('each project page lists its own chats (a parent includes nested projects), newest first, and not automation run chats', async ({ page }) => {
  await page.route('**/api/sessions', (route) => route.request().method() !== 'GET' ? route.fallback() : route.fulfill({ json: { sessions: [
    { id: 'typed-1', cwd: fwd(alpha), title: 'Typed live chat', status: 'idle', created: new Date().toISOString(), updated: new Date().toISOString() },
    { id: 'run-1', cwd: fwd(alpha), title: 'Automation run chat', status: 'idle', created: new Date().toISOString(), updated: new Date().toISOString() },
  ] } }));
  await page.route('**/api/automation-runs*', (route) => route.fulfill({ json: { runs: [{ id: 'r1', automationId: 'x', status: 'done', sessionId: 'run-1', startedAt: new Date().toISOString(), endedAt: null, error: null, summary: null, posted: true, needsInput: false, source: null, trigger: 'scheduled', event: null }] } }));
  await start(page);
  await openProject(page, 'alpha');
  const list = page.getByTestId('project-page').getByRole('list', { name: 'alpha chats' });
  await expect(list.getByText('Alpha chat one')).toBeVisible();
  await expect(list.getByText('Alpha chat two')).toBeVisible();
  await expect(list.getByText('Typed live chat')).toBeVisible();
  await expect(list.getByText('Automation run chat')).toHaveCount(0);
  await expect(list.getByText('Elsewhere only chat')).toHaveCount(0);
  // Bug 12: webapp is a folder inside alpha, so alpha's page counts its chat too. Newest first: webapp chat, then two, then one.
  await expect(list.getByText('Webapp only chat')).toBeVisible();
  const hookOrder = (await list.locator('.cn-text').allTextContents()).filter((t) => /^(Alpha chat|Webapp only)/.test(t));
  expect(hookOrder).toEqual(['Webapp only chat', 'Alpha chat two', 'Alpha chat one']);
  await openProject(page, 'webapp');
  const wlist = page.getByTestId('project-page').getByRole('list', { name: 'webapp chats' });
  await expect(wlist.getByText('Webapp only chat')).toBeVisible();
  await expect(wlist.getByText(/Alpha chat|Typed live|Elsewhere/)).toHaveCount(0);
  await openProject(page, 'elsewhere');
  const elist = page.getByTestId('project-page').getByRole('list', { name: 'elsewhere chats' });
  await expect(elist.getByText('Elsewhere only chat')).toBeVisible();
  await expect(elist.getByText(/Alpha chat|Webapp|Typed live/)).toHaveCount(0);
});

test('a message goes only to a new chat in that project folder, and switching clears the draft', async ({ page }) => {
  const posts = [];
  await page.route('**/api/sessions', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: `new-${posts.length}` } });
  });
  await start(page);
  await openProject(page, 'alpha');
  await page.getByRole('textbox', { name: 'New chat in alpha' }).fill('draft for alpha');
  await openProject(page, 'webapp');
  await expect(page.getByRole('textbox', { name: 'New chat in webapp' })).toHaveValue('');
  await openProject(page, 'alpha');
  await expect(page.getByRole('textbox', { name: 'New chat in alpha' })).toHaveValue('');
  await page.getByRole('textbox', { name: 'New chat in alpha' }).fill('hello alpha');
  await page.getByRole('button', { name: 'Start chat' }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({ cwd: alpha, prompt: 'hello alpha' });
  await expect(page).toHaveURL(/chat=live%3Anew-1/);
  await openProject(page, 'webapp');
  await page.getByRole('textbox', { name: 'New chat in webapp' }).fill('hello web');
  await page.keyboard.press('Enter');
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]).toMatchObject({ cwd: web, prompt: 'hello web' });
});

test('opening a chat from the page continues it', async ({ page }) => {
  await start(page);
  await openProject(page, 'elsewhere');
  await page.getByTestId('project-page').getByRole('button', { name: /Elsewhere only chat/ }).click();
  await expect(page).toHaveURL(/chat=/);
  await expect(page.getByTestId('project-page')).toHaveCount(0);
});

test('automations, board cards and files on each page belong to that project only', async ({ page }) => {
  await start(page);
  const pp = page.getByTestId('project-page');
  const cases = [
    ['alpha', 'Alpha recap', 'Alpha card', 'alpha-file.txt', [/Web nightly|Else job/, /Web card|Else card/, /web-file|else-file/]],
    ['webapp', 'Web nightly', 'Web card', 'web-file.txt', [/Alpha recap|Else job/, /Alpha card|Else card/, /alpha-file|else-file/]],
    ['elsewhere', 'Else job', 'Else card', 'else-file.txt', [/Alpha recap|Web nightly/, /Alpha card|Web card/, /alpha-file|web-file/]],
  ];
  for (const [name, auto, card, file, [noAuto, noCard, noFile]] of cases) {
    await openProject(page, name);
    await expect(pp.getByText(auto)).toBeVisible();
    await expect(pp.getByText(noAuto)).toHaveCount(0);
    await tab(page, 'Board');
    await expect(pp.getByText(card)).toBeVisible();
    await expect(pp.getByText(noCard)).toHaveCount(0);
    await tab(page, 'Files');
    await expect(pp.getByText(file)).toBeVisible();
    await expect(pp.getByText(noFile)).toHaveCount(0);
  }
});

test('layout at Josh sizes', async ({ page }) => {
  await start(page);
  await openProject(page, 'alpha');
  for (const [w, h] of [[1712, 1000], [2560, 1440]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const t of ['Overview', 'Board', 'Files']) {
      await tab(page, t);
      expect(await minFontSize(page)).toEqual([]);
      expect(await primaryTextColor(page)).toEqual([]);
      if (process.env.SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${t.toLowerCase()}-${w}x${h}.png`) }); }
    }
  }
});
