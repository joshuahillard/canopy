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
  for (const id of ['northwind', 'globex']) {
    folders[id] = path.join(dir, id);
    fs.mkdirSync(folders[id]);
  }
  fs.writeFileSync(path.join(dir, 'cloud-agents.json'), JSON.stringify({ agents: [
    { id: 'northwind', name: 'Northwind', cwd: folders.northwind, model: 'claude-opus-5-5' },
    { id: 'globex', name: 'Globex', cwd: folders.globex, model: 'claude-opus-5-5' },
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
  folders.loose = path.join(dir, 'loose');
  fs.mkdirSync(folders.loose);
  const seasons = [
    { name: 'northwind brief', canopy: 'northwind', cwd: folders.northwind, description: 'Summarize Northwind orders each morning.' },
    { name: 'northwind watch', canopy: 'northwind', cwd: folders.northwind, description: 'Watch the Northwind queue.' },
    { name: 'globex brief', canopy: 'globex', cwd: folders.globex, description: 'Summarize Globex tickets each morning.' },
    { name: 'loose check', cwd: folders.loose, description: 'A check no Canopy owns.' },
  ];
  for (const s of seasons) {
    const response = await fetch(`${base}/api/automations`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...s, prompt: 'Fixture only', enabled: false,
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

const open = async (page, query = '') => {
  await page.addInitScript(() => localStorage.setItem('canopy.seeded', '1'));
  await page.goto(`${base}/?view=automations${query}`);
  await expect(page.getByRole('heading', { name: 'Seasons', level: 1 })).toBeVisible();
};
const editor = (page) => page.getByRole('textbox', { name: 'Season name', exact: true });
const list = (page) => page.getByRole('complementary', { name: 'Seasons', exact: true });
const row = (page, name) => list(page).getByRole('button', { name: `Open ${name}`, exact: true });

for (const [width, height] of [[1712, 1000], [2560, 1440]]) {
  test(`the Seasons page lists every season grouped by Canopy at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    for (const name of ['northwind brief', 'northwind watch', 'globex brief', 'loose check']) await expect(row(page, name)).toBeVisible();
    for (const group of ['Northwind', 'Globex', 'No Canopy']) await expect(list(page).getByRole('region', { name: group, exact: true })).toBeVisible();
    await expect(list(page).getByRole('region', { name: 'No Canopy' }).getByRole('button', { name: 'Open loose check' })).toBeVisible();
    await expect(page.getByText('Summarize Globex tickets each morning.')).toBeVisible();
    await expect(page.locator('#main').getByText('Cloud agents')).toHaveCount(0);
    await expect(page.locator('#main').getByText('Cloud agent')).toHaveCount(0);
  });

  test(`the canopy filter in the URL narrows the list at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, '&canopy=globex');
    await expect(row(page, 'globex brief')).toBeVisible();
    await expect(row(page, 'northwind brief')).toHaveCount(0);
    await expect(row(page, 'loose check')).toHaveCount(0);
    await expect(editor(page)).toHaveValue('globex brief');
  });

  test(`the id in the URL selects a season and history navigation follows it at ${width}x${height}`, async ({ page }) => {
    const all = await (await fetch(`${base}/api/automations`)).json();
    const id = all.automations.find((a) => a.name === 'northwind watch').id;
    await page.setViewportSize({ width, height });
    await open(page, `&id=${id}`);
    await expect(editor(page)).toHaveValue('northwind watch');
    await row(page, 'globex brief').click();
    await expect(editor(page)).toHaveValue('globex brief');
    await expect(page).toHaveURL(/id=/);
    await page.goBack();
    await expect(editor(page)).toHaveValue('northwind watch');
    await expect(page.getByText('Paused', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Inactive')).toHaveCount(0);
  });

  test(`a failed toggle shows its error on the global page at ${width}x${height}`, async ({ page }) => {
    await page.route('**/api/automations/*', async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      await route.fulfill({ status: 500, json: { error: 'Toggle failed' } });
    });
    await page.setViewportSize({ width, height });
    await open(page);
    await list(page).getByRole('switch', { name: 'Enable northwind brief', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Toggle failed');
  });
}
