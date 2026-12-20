// Foreman account picker end-to-end tests. Run from the repo root after `npm --prefix web run build`:
//   web/node_modules/.bin/playwright test e2e/account-picker.spec.mjs
// Screenshots go to the test's output folder. Synthetic accounts only.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { localName } from '../server/setup.mjs';

let dir, server, base, root, other, prevForeman;
test.describe.configure({ mode: 'serial', timeout: 60_000 });
test.use({ viewport: { width: 1712, height: 1000 }, deviceScaleFactor: 1, colorScheme: 'dark' });

test.beforeAll(async () => {
  const scratch = path.join(import.meta.dirname, '..', '.e2e-scratch');
  fs.mkdirSync(scratch, { recursive: true });
  dir = fs.mkdtempSync(path.join(scratch, 'account-picker-'));
  root = path.join(dir, 'customers');
  other = path.join(dir, 'plain');
  for (const name of ['acme', 'globex', 'initech']) { fs.mkdirSync(path.join(root, name), { recursive: true }); fs.writeFileSync(path.join(root, name, 'task.md'), 'x'); }
  fs.mkdirSync(path.join(root, 'no-task'));
  fs.mkdirSync(other);
  fs.mkdirSync(path.join(dir, 'events'));
  fs.mkdirSync(path.join(dir, 'foreman'));
  fs.writeFileSync(path.join(dir, 'foreman', 'workspaces.json'), JSON.stringify({ schema: 'foreman-plugin-workspaces/1', workspaces: [{ id: 'customers', root, team: true }] }));
  fs.writeFileSync(path.join(dir, 'canopy.json'), JSON.stringify({ version: 1, user: 'Josh', setupDone: true, machines: [{ name: localName(), label: 'Main-PC', local: true }] }));
  prevForeman = process.env.FOREMAN_HOME;
  process.env.FOREMAN_HOME = path.join(dir, 'foreman');
  const engines = { get: () => ({ updated: null, hosts: { [localName()]: { ok: true, engines: {} } } }), busy: () => false, refresh: async () => ({}) };
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions'), engines });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  if (prevForeman === undefined) delete process.env.FOREMAN_HOME; else process.env.FOREMAN_HOME = prevForeman;
  fs.rmSync(dir, { recursive: true, force: true });
});

async function newChatIn(page, folder) {
  await fetch(`${base}/api/projects`, { method: 'PUT', body: JSON.stringify({ id: localName(), folder }) });
  // The project folder seeds the New chat composer on Home, which raises the account picker over the page for a workspace root.
  await page.goto(base);
}
const picker = (page) => page.getByRole('dialog', { name: 'Choose an account' });
const folderBox = (page) => page.getByLabel('Folder', { exact: true });

test('a workspace root asks for the account, lists only folders with task.md, and passes the font and color checks', async ({ page }, info) => {
  await newChatIn(page, root);
  await expect(picker(page)).toBeVisible();
  const options = picker(page).getByRole('option');
  await expect(options).toHaveText([/^All accounts \(workspace root\)/, /^acme/, /^globex/, /^initech/]);
  await expect(picker(page)).toContainText('3 accounts, type to filter');
  await page.getByRole('combobox', { name: 'Account' }).fill('glo');
  const checks = [];
  for (const [w, h, name] of [[1712, 1000, 'picker-1712'], [2560, 1440, 'picker-2560']]) {
    await page.setViewportSize({ width: w, height: h });
    await expect(picker(page)).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    checks.push(await picker(page).evaluate((dlg) => {
      const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const texts = [...dlg.querySelectorAll('*')].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || el.tagName === 'INPUT').filter((el) => el.getClientRects().length);
      const sizes = texts.map((el) => parseFloat(getComputedStyle(el).fontSize));
      // Primary text is the .text-text elements (account names and the typed filter); .text-2 notes, section headings and the footer are the secondary lines.
      const primary = [...dlg.querySelectorAll('.text-text, input')].filter((el) => el.getClientRects().length).map((el) => getComputedStyle(el).color);
      return { minFont: Math.min(...sizes), primary: primary.sort((a, b) => lum(a) - lum(b))[0], lum: Math.min(...primary.map(lum)) };
    }));
  }
  for (const c of checks) { expect(c.minFont).toBeGreaterThanOrEqual(11.5); expect(c.lum).toBeGreaterThanOrEqual(0xe0 * 0.9999); }
  await page.setViewportSize({ width: 1712, height: 1000 });
});

test('typing glo filters to globex and Enter starts the chat in the globex folder', async ({ page }) => {
  await newChatIn(page, root);
  await page.getByRole('combobox', { name: 'Account' }).fill('glo');
  await expect(picker(page).getByRole('option')).toHaveText([/^globex/]);
  await page.keyboard.press('Enter');
  await expect(picker(page)).toHaveCount(0);
  await expect(folderBox(page)).toHaveValue(fs.realpathSync(path.join(root, 'globex')));
});

test('Esc cancels the new chat', async ({ page }) => {
  await newChatIn(page, root);
  await expect(picker(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker(page)).toHaveCount(0);
  // Home is the composer, so cancelling leaves it on screen with no chat started.
  await expect(page.getByRole('heading', { name: 'What should we work on?' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('chat')).toBeNull();
});

test('a folder that is not a workspace shows no picker', async ({ page }) => {
  await newChatIn(page, other);
  await expect(folderBox(page)).toHaveValue(other);
  await page.waitForTimeout(500);
  await expect(picker(page)).toHaveCount(0);
});

test('Send is held while the workspace lookup is pending and the picker shows', async ({ page }) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  await page.route('**/api/projects/foreman-accounts*', async (route) => { await gate; await route.continue(); });
  await newChatIn(page, root);
  await page.getByLabel('First prompt').fill('hello');
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
  release();
  await expect(picker(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
});

test('a lookup that returns after the folder changed opens no picker', async ({ page }) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  await page.route('**/api/projects/foreman-accounts*', async (route) => { await gate; await route.continue(); });
  await newChatIn(page, root);
  await folderBox(page).fill(other);
  release();
  await page.waitForTimeout(500);
  await expect(picker(page)).toHaveCount(0);
  await expect(folderBox(page)).toHaveValue(other);
});

test('Home falls back to a workspace root project folder and asks for the account', async ({ page }) => {
  await fetch(`${base}/api/projects`, { method: 'PUT', body: JSON.stringify({ id: localName(), folder: root }) });
  await page.goto(base);
  await expect(picker(page)).toBeVisible();
});
