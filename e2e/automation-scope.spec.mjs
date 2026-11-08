import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dir, server, base;
const folders = {};
const saved = {};
test.use({ colorScheme: 'dark', deviceScaleFactor: 1 });

test.beforeAll(async () => {
  const scratch = path.join(os.tmpdir(), 'agent-scratch');
  fs.mkdirSync(scratch, { recursive: true });
  dir = fs.mkdtempSync(path.join(scratch, 'automation-scope-'));
  const env = {
    CANOPY_DATA_ROOT: dir, CANOPY_CONFIG: path.join(dir, 'canopy.json'),
    CLAUDE_CONFIG_DIR: path.join(dir, 'claude'), CLAUDE_PROJECTS: path.join(dir, 'claude', 'projects'),
    CODEX_SESSIONS: path.join(dir, 'codex-sessions'), CANOPY_USAGE_CACHE: path.join(dir, 'usage.json'),
    CANOPY_ACCOUNTS: path.join(dir, 'accounts.json'), CANOPY_MONOCODE_DB: path.join(dir, 'monocode.db'),
    OBSIDIAN_CONFIG: path.join(dir, 'obsidian.json'),
  };
  for (const [key, value] of Object.entries(env)) { saved[key] = process.env[key]; process.env[key] = value; }
  fs.writeFileSync(env.CANOPY_CONFIG, JSON.stringify({ version: 1, user: 'Test', setupDone: true, machines: [] }));
  for (const id of ['garden', 'orchard']) {
    folders[id] = path.join(dir, id);
    fs.mkdirSync(folders[id]);
  }
  fs.writeFileSync(path.join(dir, 'cloud-agents.json'), JSON.stringify({ agents: [
    { id: 'garden', name: 'Garden', cwd: folders.garden, model: 'claude-opus-5-5' },
    { id: 'orchard', name: 'Orchard', cwd: folders.orchard, model: 'claude-opus-5-5' },
  ] }));
  const { createServer } = await import('../server/server.mjs');
  server = createServer({
    dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions'), secretsDir: dir,
    agentUsage: { version: 0, apply: (state) => state, refresh: async () => false },
    loadModule: async () => ({ getUsage: async () => {} }),
    cloudAgents: { list: async () => ({ sources: [], runs: [] }) },
    limits: { get: async () => ({}) },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const id of ['garden', 'orchard']) {
    const response = await fetch(`${base}/api/automations`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: `${id} weekly`, prompt: 'Fixture only', cwd: folders[id], canopy: id, enabled: false,
        triggers: [{ id: 't1', kind: 'time', scheduleKind: 'daily', time: '09:00' }] }),
    });
    expect(response.status, await response.text()).toBe(201);
  }
});

test.afterAll(async () => {
  if (server) {
    server.closeClients();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

const navigate = (page, id) => page.evaluate((next) => {
  history.pushState(null, '', `?view=canopy&id=${next}&mode=automations`);
  dispatchEvent(new PopStateEvent('popstate'));
}, id);
const openGarden = async (page) => {
  await page.addInitScript(() => localStorage.setItem('canopy.seeded', '1'));
  await page.goto(`${base}/?view=home`);
  await page.getByRole('button', { name: 'Garden', exact: true }).click();
  await page.getByRole('radio', { name: 'Automations', exact: true }).click();
  await expect(page).toHaveURL(`${base}/?view=canopy&id=garden&mode=automations`);
};
const editor = (page) => page.getByRole('textbox', { name: 'Automation name', exact: true });
const list = (page) => page.getByRole('complementary', { name: 'Automations', exact: true });

for (const [width, height] of [[1712, 1000], [2560, 1440]]) {
  test(`a delayed create cannot replace a later draft after returning to its canopy at ${width}x${height}`, async ({ page }) => {
    let release, started;
    const pending = new Promise((resolve) => { started = resolve; });
    const response = new Promise((resolve) => { release = resolve; });
    await page.route('**/api/automations', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      started();
      await response;
      await route.fulfill({ status: 201, json: { ...route.request().postDataJSON(), id: 'delayed-garden' } });
    });
    await page.setViewportSize({ width, height });
    await openGarden(page);
    await list(page).getByRole('button', { name: 'New automation', exact: true }).click();
    await page.getByRole('button', { name: /Start from scratch/ }).click();
    await editor(page).fill('Garden pending create');
    await page.getByRole('textbox', { name: 'Instructions', exact: true }).fill('Fixture only');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await pending;
    await navigate(page, 'orchard');
    await expect(editor(page)).toHaveValue('orchard weekly');
    await navigate(page, 'garden');
    await expect(editor(page)).toHaveValue('garden weekly');
    await list(page).getByRole('button', { name: 'New automation', exact: true }).click();
    await page.getByRole('button', { name: /Start from scratch/ }).click();
    await editor(page).fill('Garden later draft');
    const completed = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/automations');
    const refreshed = page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/automations');
    release();
    await (await completed).finished();
    await refreshed;
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.getByRole('button', { name: 'Create', exact: true })).toBeEnabled();
    await expect(editor(page)).toHaveValue('Garden later draft');
    const dialog = page.waitForEvent('dialog');
    const leave = list(page).getByRole('button', { name: 'New automation', exact: true }).click();
    await (await dialog).dismiss();
    await leave;
    await expect(editor(page)).toHaveValue('Garden later draft');
  });

  test(`a delayed toggle error stays in its original canopy at ${width}x${height}`, async ({ page }) => {
    let release, started;
    const pending = new Promise((resolve) => { started = resolve; });
    const response = new Promise((resolve) => { release = resolve; });
    await page.route('**/api/automations/*', async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      started();
      await response;
      await route.fulfill({ status: 500, json: { error: 'Garden toggle failed' } });
    });
    await page.setViewportSize({ width, height });
    await openGarden(page);
    await list(page).getByRole('switch', { name: 'Enable garden weekly', exact: true }).click();
    await pending;
    await navigate(page, 'orchard');
    await expect(editor(page)).toHaveValue('orchard weekly');
    const completed = page.waitForResponse((r) => r.request().method() === 'PATCH');
    const refreshed = page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/automations');
    release();
    await (await completed).finished();
    await refreshed;
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(editor(page)).toHaveValue('orchard weekly');
  });

  test(`history navigation selects the current canopy's editor at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openGarden(page);
    await expect(editor(page)).toHaveValue('garden weekly');
    await list(page).getByRole('button', { name: 'New automation', exact: true }).click();
    await page.getByRole('button', { name: 'Open garden weekly', exact: true }).click();
    await navigate(page, 'orchard');
    await expect(page.getByRole('button', { name: 'Open orchard weekly', exact: true })).toBeVisible();
    await expect(editor(page)).toHaveValue('orchard weekly');
    await page.goBack();
    await expect(editor(page)).toHaveValue('garden weekly');
  });

  test(`switching canopy clears drafts and filters at ${width}x${height}`, async ({ page }) => {
    const dialogs = [];
    page.on('dialog', async (dialog) => { dialogs.push(dialog.message()); await dialog.dismiss(); });
    await page.setViewportSize({ width, height });
    await openGarden(page);
    await expect(editor(page)).toHaveValue('garden weekly');
    await list(page).getByRole('button', { name: 'New automation', exact: true }).click();
    await page.getByRole('button', { name: /Start from scratch/ }).click();
    await editor(page).fill('Garden unsaved draft');
    await page.getByRole('textbox', { name: 'Filter automations', exact: true }).fill('garden');
    await navigate(page, 'orchard');
    await expect(editor(page)).toHaveValue('orchard weekly');
    await expect(page.getByRole('textbox', { name: 'Filter automations', exact: true })).toHaveValue('');
    await list(page).getByRole('button', { name: 'New automation', exact: true }).click();
    await page.getByRole('button', { name: /Start from scratch/ }).click();
    await expect(editor(page)).toHaveValue('');
    await expect(page.getByRole('textbox', { name: 'Folder path', exact: true })).toHaveValue(folders.orchard);
    expect(dialogs).toEqual([]);
  });
}
