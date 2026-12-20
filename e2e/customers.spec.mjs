// Foreman Customers page end-to-end tests. Run from the repo root after `npm --prefix web run build`:
//   web/node_modules/.bin/playwright test e2e/customers.spec.mjs
// Synthetic accounts only (northwind, globex, acme-health) in a scratch folder.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { localName } from '../server/setup.mjs';

let dir, server, base, root, prevForeman, prevClaude;
test.describe.configure({ mode: 'serial', timeout: 60_000 });
test.use({ viewport: { width: 1712, height: 1000 }, deviceScaleFactor: 1, colorScheme: 'dark' });

const taskMd = (key, items) => `# ${key}\n\n[Runbook](https://example.com/runbook)\n\n${items.map(([slug, status, next]) =>
  `## ${key}:${slug}\n**Status:** ${status}\n**Tracker:** https://example.com/t/${slug}\n\n### Next action\n${next}\n`).join('\n')}`;
const write = (p, text) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
const q = (o) => new URLSearchParams(o).toString();
const accountsUrl = () => `${base}/api/projects/foreman-accounts?${q({ folder: root })}`;
const NORTH = () => path.join(root, 'northwind');

test.beforeAll(async () => {
  const scratch = path.join(import.meta.dirname, '..', '.e2e-scratch');
  fs.mkdirSync(scratch, { recursive: true });
  dir = fs.realpathSync(fs.mkdtempSync(path.join(scratch, 'customers-')));
  root = path.join(dir, 'customers');
  const accounts = {
    northwind: [['sso-login', 'Open', 'Ask the customer for the SAML metadata.'], ['billing-sync', 'Blocked', 'Wait for finance.']],
    globex: [['intake-form', 'Open', 'Draft the intake reply.'], ['old-report', 'Closed', 'None.']],
    'acme-health': [['hl7-feed', 'Open', 'Check the feed mapping.'], ['audit-log', 'Open', 'Export the log.'], ['retention', 'Closed', 'None.']],
  };
  for (const [key, items] of Object.entries(accounts)) {
    write(path.join(root, key, 'task.md'), taskMd(key, items));
    write(path.join(root, key, 'tests.md'), `# Tests\n\n\`\`\`json foreman-tests\n${JSON.stringify({ customer: key, suites: [{ name: `${key}-smoke` }] })}\n\`\`\`\n`);
  }
  write(path.join(NORTH(), 'evidence', 'receipt-1.md'), '# Receipt\nNorthwind receipt text 4417.\n');
  fs.mkdirSync(path.join(dir, 'events'));
  fs.mkdirSync(path.join(dir, 'foreman'));
  write(path.join(dir, 'foreman', 'workspaces.json'), JSON.stringify({ schema: 'foreman-plugin-workspaces/1', workspaces: [{ id: 'customers', root, team: true }] }));
  write(path.join(dir, 'canopy.json'), JSON.stringify({ version: 1, user: 'Josh', setupDone: true, machines: [{ name: localName(), label: 'Main-PC', local: true }] }));
  // Claude home with one user skill and one installed foreman plugin skill.
  const claude = path.join(dir, 'claude');
  const plug = path.join(dir, 'foreman-plugin');
  write(path.join(claude, 'skills', 'ceops-foreman', 'SKILL.md'), '---\nname: ceops-foreman\ndescription: Work a CEOPS ticket\n---\nBody\n');
  write(path.join(plug, 'skills', 'track-customer-work', 'SKILL.md'), '---\nname: track-customer-work\ndescription: Track customer work\n---\nBody\n');
  write(path.join(claude, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'foreman@local': [{ scope: 'user', installPath: plug, version: '1.0.0' }] } }));
  prevForeman = process.env.FOREMAN_HOME;
  prevClaude = process.env.CLAUDE_CONFIG_DIR;
  process.env.FOREMAN_HOME = path.join(dir, 'foreman');
  process.env.CLAUDE_CONFIG_DIR = claude;
  const engines = { get: () => ({ updated: null, hosts: { [localName()]: { ok: true, engines: {} } } }), busy: () => false, refresh: async () => ({}) };
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions'), engines });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/projects`, { method: 'PUT', body: JSON.stringify({ id: localName(), folder: root }) });
});

test.afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  if (prevForeman === undefined) delete process.env.FOREMAN_HOME; else process.env.FOREMAN_HOME = prevForeman;
  if (prevClaude === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prevClaude;
  fs.rmSync(dir, { recursive: true, force: true });
});

test('API: accounts, account context, file read and skills', async () => {
  const list = await (await fetch(accountsUrl())).json();
  expect(list.workspace).toBe(true);
  const by = Object.fromEntries(list.accounts.map((a) => [a.key, a]));
  expect(Object.keys(by).sort()).toEqual(['acme-health', 'globex', 'northwind']);
  expect([by.northwind.open, by.northwind.blocked]).toEqual([2, 1]);
  expect([by.globex.open, by.globex.blocked]).toEqual([1, 0]);
  expect([by['acme-health'].open, by['acme-health'].blocked]).toEqual([2, 0]);

  const ctx = await (await fetch(`${base}/api/projects/foreman-account?${q({ folder: NORTH() })}`)).json();
  expect(ctx.key).toBe('northwind');
  expect(ctx.work.map((w) => w.id)).toContain('northwind:sso-login');
  expect(ctx.work.find((w) => w.id === 'northwind:sso-login').nextAction).toMatch(/SAML/);
  expect(ctx.links.map((l) => l.url)).toContain('https://example.com/runbook');
  expect(ctx.tests.suites.map((s) => s.name)).toContain('northwind-smoke');
  expect(ctx.tests.receipts.map((r) => r.path).join()).toContain('receipt-1.md');
  expect(ctx.files.map((f) => f.path)).toContain('task.md');

  const file = await fetch(`${base}/api/projects/foreman-file?${q({ folder: NORTH(), path: 'evidence/receipt-1.md' })}`);
  expect(file.status).toBe(200);
  expect((await file.json()).text).toContain('Northwind receipt text 4417.');
  const bad = await fetch(`${base}/api/projects/foreman-file?${q({ folder: NORTH(), path: '../globex/task.md' })}`);
  expect(bad.status).toBe(404);

  const { skills } = await (await fetch(`${base}/api/projects/foreman-skills`)).json();
  const sk = Object.fromEntries(skills.map((s) => [s.name, s]));
  expect(sk['ceops-foreman']?.group).toBe('Foreman');
  expect(sk['foreman:track-customer-work']?.group).toBe('Foreman');
});

test('Customers page lists accounts, filters, selects, shows actions and the context tabs', async ({ page }) => {
  await page.goto(`${base}/?view=customers`);
  const nav = page.getByRole('navigation', { name: 'Accounts' });
  await expect(nav.getByRole('button')).toHaveCount(3);
  for (const key of ['northwind', 'globex', 'acme-health']) await expect(nav.getByRole('button', { name: new RegExp(key) })).toContainText('open');
  await nav.getByLabel('Filter accounts').fill('glo');
  await expect(nav.getByRole('button')).toHaveCount(1);
  await nav.getByRole('button', { name: /globex/ }).click();
  await expect(page).toHaveURL(/account=/);
  const actions = page.getByLabel('Actions', { exact: true });
  for (const name of ['Work a ticket', 'Track work', 'File to CEOPS', 'Intake request', 'Onboarding status']) await expect(actions.getByRole('button', { name })).toBeVisible();
  await expect(actions.getByRole('button')).toHaveCount(5);
  await expect(page.getByPlaceholder('New chat for globex')).toBeVisible();
  // Tabs, on northwind for the evidence file.
  await nav.getByLabel('Filter accounts').fill('');
  await nav.getByRole('button', { name: /northwind/ }).click();
  const ctx = page.getByTestId('account-context');
  await expect(ctx).toBeVisible();
  const tab = (n) => ctx.getByRole('radio', { name: n }).or(ctx.getByRole('tab', { name: n })).or(ctx.getByRole('button', { name: n })).first();
  await expect(ctx).toContainText('sso-login');
  await tab('Tests').click();
  await expect(ctx).toContainText('northwind-smoke');
  await tab('Links').click();
  await expect(ctx).toContainText('Runbook');
  await tab('Files').click();
  await ctx.getByRole('button', { name: /receipt-1\.md/ }).click();
  await expect(ctx.locator('pre')).toContainText('Northwind receipt text 4417.');
});

test('/ menu lists the ceops-foreman skill in a new chat composer', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: {} })));
  // The registered root is a workspace, so New chat asks for an account first.
  await page.getByRole('combobox', { name: 'Account' }).fill('glo');
  await page.keyboard.press('Enter');
  const box = page.getByLabel('First prompt');
  await box.click();
  await page.keyboard.type('/ceops');
  const menu = page.getByRole('listbox', { name: 'Saved prompts' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('option', { name: /ceops-foreman/ })).toBeVisible();
});

test('palette shows accounts, one Set default model row, and the last row is fully visible', async ({ page }) => {
  await page.goto(`${base}/?view=customers`);
  await expect(page.getByRole('navigation', { name: 'Accounts' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByRole('combobox', { name: 'Command palette' });
  await expect(input).toBeVisible();
  await input.fill('glob');
  await expect(page.getByRole('listbox', { name: 'Results' }).getByRole('option', { name: /globex/ })).toBeVisible();
  await input.fill('');
  const list = page.getByRole('listbox', { name: 'Results' });
  await expect(list.getByRole('option').first()).toBeVisible();
  await expect(list.getByRole('option', { name: /^Set default model\.\.\./ })).toHaveCount(1);
  for (let i = 0; i < 80; i++) await page.keyboard.press('ArrowDown');
  const rows = list.getByRole('option');
  await expect(async () => {
    const last = await rows.last().boundingBox();
    const box = await list.boundingBox();
    expect(last.y).toBeGreaterThanOrEqual(box.y - 0.5);
    expect(last.y + last.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
  }).toPass({ timeout: 5000 });
});
