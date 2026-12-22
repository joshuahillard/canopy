// Sidebar Projects end-to-end tests. Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/projects.spec.mjs
// Screenshots go to %TEMP%/projects-sidebar when PROJECTS_SHOTS=1.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { localName } from '../server/setup.mjs';

let dir, server, base, folder, localProject, streamOnline = true;
test.describe.configure({ mode: 'serial', timeout: 60_000 });
test.use({ viewport: { width: 1712, height: 1000 }, colorScheme: process.env.PROJECTS_THEME === 'light' ? 'light' : 'dark' });

// The New project folder hint follows the OS (web/src/projects/NewProject.tsx).
const LOCAL_PATH_HINT = process.platform === 'darwin' ? '/Users/you/Developer/project' : 'C:/Users/you/project';
const SHOTS = path.join(os.tmpdir(), 'projects-sidebar');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFUlEQVR4nGP4z8Dwn4EBCBgY4AwAT3EDAU8k0OkAAAAASUVORK5CYII=', 'base64');
const hook = (event, body) => fetch(`${base}/hooks/${event}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': localName() }, body: JSON.stringify(body) });

test.beforeAll(async () => {
  // Chats under a temp directory are runs, not chats (shared/reduce.mjs TEMP_DIR), so the project folder lives under the repo instead.
  const scratch = path.join(import.meta.dirname, '..', '.e2e-scratch');
  fs.mkdirSync(scratch, { recursive: true });
  dir = fs.mkdtempSync(path.join(scratch, 'projects-'));
  folder = path.join(dir, 'Library Nook');
  fs.mkdirSync(folder);
  fs.mkdirSync(path.join(dir, 'events'));
  fs.writeFileSync(path.join(dir, 'canopy.json'), JSON.stringify({
    version: 1, user: 'Josh', setupDone: true,
    machines: [{ name: localName(), label: 'Main-PC', local: true }, { name: 'STREAM-PC', label: 'Stream-PC', ssh: 'josh@stream-pc' }],
  }));
  const engines = { get: () => ({ updated: null, hosts: { [localName()]: { ok: true, engines: {} }, 'STREAM-PC': { ok: streamOnline, engines: {} } } }), busy: () => false, refresh: async () => ({}) };
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions'), engines });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await hook('UserPromptSubmit', { session_id: 'pj-a', cwd: 'C:/work/demo', prompt: 'Plan the release' });
  await hook('Stop', { session_id: 'pj-a', cwd: 'C:/work/demo', last_assistant_message: 'Done.' });
  await hook('UserPromptSubmit', { session_id: 'pj-in', cwd: path.join(folder, 'sub').split(path.sep).join('/'), prompt: 'Inside folder chat' });
  await fetch(`${base}/api/projects`, { method: 'PUT', body: JSON.stringify({ id: localName(), folder }) });
  localProject = (await (await fetch(`${base}/api/projects`)).json()).projects.find((p) => p.isLocal).name;
  if (process.env.PROJECTS_SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
});

test.afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

// Project rows live in the Projects sheet; these tests open it after loading the page.
const openSheet = async (page, url = base) => {
  await page.goto(url);
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Projects' })).toBeVisible();
};

const main = (page) => page.getByRole('button', { name: new RegExp(`^${localProject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) });
const shot = async (page, name) => { if (process.env.PROJECTS_SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${process.env.PROJECTS_THEME ?? 'dark'}.png`) }); };

test('machines are projects named after the PCs, with the folder and a globe for the remote one', async ({ page }) => {
  await openSheet(page);
  await expect(page.getByText('Projects', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Machines', { exact: true })).toHaveCount(0);
  await expect(main(page)).toContainText('Library Nook');
  await expect(page.getByRole('button', { name: /^Stream-PC/ }).getByTitle('Connected')).toBeVisible();
  await expect(main(page).getByTitle('Connected')).toHaveCount(0);
  await shot(page, 'sidebar');
});

test('globe is gray when the remote PC is not connected', async ({ page }) => {
  streamOnline = false;
  await openSheet(page);
  await expect(page.getByRole('button', { name: /^Stream-PC/ }).getByTitle('Not connected')).toBeVisible();
  streamOnline = true;
});

test('rename and color from the right-click menu persist across reload', async ({ page }) => {
  await openSheet(page);
  await main(page).click({ button: 'right' });
  const menu = page.getByRole('dialog', { name: 'Project settings' });
  await expect(menu).toBeVisible();
  await expect(menu.getByText('Mascot')).toHaveCount(0);
  await menu.getByRole('menuitem', { name: 'Edit project' }).click();
  await expect(menu.getByText('Optional, replaces folder icon')).toBeVisible();
  await shot(page, 'menu');
  const name = menu.getByLabel('Project name');
  await name.fill('Home base');
  await name.press('Enter');
  await expect(page.getByRole('button', { name: /^Home base/ })).toBeVisible();
  await page.getByRole('button', { name: /^Home base/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit project' }).click();
  await page.getByRole('radio', { name: 'Teal' }).click();
  await expect(page.getByRole('radio', { name: 'Teal' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await openSheet(page, page.url());
  await expect(page.getByRole('button', { name: /^Home base/ })).toBeVisible();
  const saved = await (await fetch(`${base}/api/projects`)).json();
  expect(saved.projects.find((p) => p.isLocal)).toMatchObject({ name: 'Home base', color: 'teal' });
});

test('the more button opens the menu from the keyboard; remote reveal is disabled', async ({ page }) => {
  await openSheet(page);
  const row = page.locator('.aw-proj', { hasText: 'Stream-PC' });
  await row.getByRole('button', { name: 'Project settings for Stream-PC' }).focus();
  await page.keyboard.press('Enter');
  const reveal = page.getByRole('menuitem', { name: 'Reveal in folder' });
  await expect(reveal).toHaveAttribute('aria-disabled', 'true');
  await expect(reveal).toHaveAttribute('title', /this PC/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Project settings' })).toBeHidden();
});

test('logo upload replaces the folder icon', async ({ page }) => {
  await openSheet(page);
  await page.getByRole('button', { name: /^Home base/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit project' }).click();
  await page.getByLabel('Upload project logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('.aw-proj', { hasText: 'Home base' }).locator('img')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('pin moves a project to the top; archive hides it and Restore brings it back', async ({ page }) => {
  await openSheet(page);
  await page.getByRole('button', { name: /^Stream-PC/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin project' }).click();
  await expect(page.locator('.aw-proj').first()).toContainText('Stream-PC');
  await page.getByRole('button', { name: /^Stream-PC/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(page.getByRole('button', { name: /^Stream-PC/ })).toHaveCount(0);
  await page.goto(`${base}/?view=settings&section=archive`);
  // Unarchive does not wait for the save, so the reload waits for it here.
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/api/projects'));
  await page.getByRole('button', { name: 'Unarchive' }).click();
  await saved;
  await openSheet(page);
  await expect(page.getByRole('button', { name: /^Stream-PC/ })).toBeVisible();
});

test('delete asks first and leaves the folder alone', async ({ page }) => {
  await openSheet(page);
  await page.getByRole('button', { name: /^Stream-PC/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByText('Files are not touched.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove project' }).click();
  await expect(page.getByRole('button', { name: /^Stream-PC/ })).toHaveCount(0);
  expect(fs.existsSync(folder)).toBe(true);
});

test('a project row opens its page with only the chats inside its folder, and Recents stays whole', async ({ page }) => {
  // These chats arrive by hook, so Recents shows them only with From: Everywhere.
  await page.addInitScript(() => localStorage.setItem('canopy.chatFilter', JSON.stringify({ everywhere: true })));
  await openSheet(page);
  const nav = page.getByRole('navigation', { name: 'Canopy' });
  await page.getByRole('button', { name: /^Home base/ }).click();
  // Picking a project closes the sheet and marks the Projects item as the current page.
  await expect(page.getByRole('button', { name: 'Projects', exact: true })).toHaveAttribute('aria-current', 'page');
  const list = page.getByTestId('project-page').getByRole('list', { name: 'Home base chats' });
  await expect(list.getByText('Inside folder chat')).toBeVisible();
  await expect(list.getByText('Plan the release')).toHaveCount(0);
  // Picking a project no longer filters Recents, and the project row has no chat tree of its own.
  await expect(nav.getByRole('group', { name: 'Recents' }).getByText('Plan the release')).toBeVisible();
  await expect(nav.getByRole('button', { name: 'All chats' })).toHaveCount(0);
  await expect(page.locator('.aw-proj', { hasText: 'Home base' }).getByRole('button', { name: /^(Collapse|Expand) Home base/ })).toHaveCount(0);
});

test('a topic project needs only a name and collects chats about it from any folder', async ({ page }) => {
  const elsewhere = (name) => { fs.mkdirSync(path.join(dir, name), { recursive: true }); return path.join(dir, name).split(path.sep).join('/'); };
  await hook('UserPromptSubmit', { session_id: 'zd-1', cwd: elsewhere('repo-one'), prompt: 'Draft the Zendesk macro for refunds' });
  await hook('UserPromptSubmit', { session_id: 'zd-2', cwd: elsewhere('repo-two'), prompt: 'Why does this zendesk ticket bounce?' });
  await hook('UserPromptSubmit', { session_id: 'zd-no', cwd: elsewhere('repo-two'), prompt: 'Tune the zendesky thing' });
  await openSheet(page);
  await page.getByRole('button', { name: 'New project' }).click();
  const form = page.getByRole('dialog', { name: 'New project' });
  await form.getByLabel('Project name').fill('Zendesk Self-Service');
  await expect(form.getByLabel('Chats about')).toHaveValue('zendesk');
  await form.getByRole('button', { name: 'Create project' }).click();
  await expect(form).toBeHidden();
  const list = page.getByTestId('project-page').getByRole('list', { name: 'Zendesk Self-Service chats' });
  await expect(list.getByText('Draft the Zendesk macro for refunds')).toBeVisible();
  await expect(list.getByText('Why does this zendesk ticket bounce?')).toBeVisible();
  await expect(list.getByText('Tune the zendesky thing')).toHaveCount(0);
  const saved = await (await fetch(`${base}/api/projects`)).json();
  expect(saved.projects.find((p) => p.name === 'Zendesk Self-Service')).toMatchObject({ folder: null, topic: { keywords: ['zendesk'] } });
});

test('the Projects item opens a searchable sheet that Escape closes and returns focus from', async ({ page }) => {
  await page.goto(base);
  const item = page.getByRole('button', { name: 'Projects', exact: true });
  await expect(item).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(item).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: /^Home base/ })).toHaveCount(0);
  await item.click();
  await expect(item).toHaveAttribute('aria-expanded', 'true');
  const search = page.getByLabel('Search projects');
  await expect(search).toBeFocused();
  await expect(page.getByRole('button', { name: /^Home base/ })).toBeVisible();
  // Stream-PC is gone by now (the delete test); the topic test made Zendesk Self-Service.
  await search.fill('zendesk');
  await expect(page.getByRole('button', { name: /^Home base/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Zendesk Self-Service/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Projects' })).toHaveCount(0);
  await expect(item).toBeFocused();
  await item.click();
  await page.mouse.click(900, 500);
  await expect(page.getByRole('dialog', { name: 'Projects' })).toHaveCount(0);
});

test('the New project action in the Projects sheet creates a project; bad folders show the server message', async ({ page }) => {
  const made = path.join(dir, 'Side quest');
  fs.mkdirSync(made);
  await openSheet(page);
  const plus = page.getByRole('button', { name: 'New project' });
  await expect(plus).toContainText('New project');
  await plus.focus();
  await page.keyboard.press('Enter');
  const form = page.getByRole('dialog', { name: 'New project' });
  await expect(form.getByLabel('Project name')).toBeFocused();
  await form.getByLabel('Project name').fill('Side quest');
  await expect(form.getByLabel('Machine')).toHaveValue(localName());
  await form.getByPlaceholder(LOCAL_PATH_HINT).fill(path.join(dir, 'missing').split(path.sep).join('/'));
  await form.getByRole('radio', { name: 'Coral' }).click();
  await shot(page, 'new-project');
  await form.getByRole('button', { name: 'Create project' }).click();
  await expect(form.getByRole('alert')).toContainText('existing directory');
  await expect(form.getByPlaceholder(LOCAL_PATH_HINT)).toBeFocused();
  await form.getByPlaceholder(LOCAL_PATH_HINT).fill(made.split(path.sep).join('/'));
  await form.getByRole('button', { name: 'Create project' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole('button', { name: 'Projects', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  const row = page.getByRole('button', { name: /^Side quest/ });
  await expect(row).toBeVisible();
  await expect(row).toHaveAttribute('aria-current', 'page');
  await shot(page, 'projects-after-create');
  const saved = await (await fetch(`${base}/api/projects`)).json();
  expect(saved.projects.find((p) => p.name === 'Side quest')).toMatchObject({ host: localName(), color: 'coral', folder: made.split(path.sep).join('/') });
  await openSheet(page, page.url());
  await expect(page.getByRole('button', { name: /^Side quest/ })).toBeVisible();
});

test('a remote project takes a typed path and rejects shell characters; Escape closes the form', async ({ page }) => {
  await openSheet(page);
  await page.getByRole('button', { name: 'New project' }).click();
  const form = page.getByRole('dialog', { name: 'New project' });
  await form.getByLabel('Project name').fill('Stage');
  await form.getByLabel('Machine').selectOption('STREAM-PC');
  await form.getByPlaceholder('Absolute path on that machine').fill('C:/work/$(x)');
  await form.getByRole('button', { name: 'Create project' }).click();
  await expect(form.getByRole('alert')).toContainText('characters a remote path cannot use');
  await form.getByPlaceholder('Absolute path on that machine').fill('C:/work/stage');
  await form.getByRole('button', { name: 'Create project' }).click();
  await expect(form).toBeHidden();
  await openSheet(page, page.url());
  await expect(page.getByRole('button', { name: /^Stage/ })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'New project' })).toBeHidden();
});

test('a click inside the in-app folder browser keeps the New project form open', async ({ page }) => {
  await page.route('**/api/fs/pick', (route) => route.fulfill({ status: 500, body: '{}' }));
  await openSheet(page);
  await page.getByRole('button', { name: 'New project' }).click();
  const form = page.getByRole('dialog', { name: 'New project' });
  await form.getByRole('button', { name: 'Choose a folder' }).click();
  const browser = page.getByRole('dialog', { name: 'Choose a project folder' });
  await expect(browser).toBeVisible();
  await browser.getByRole('heading', { name: 'Choose a project folder' }).click();
  await browser.getByRole('list', { name: 'Folders' }).click();
  await expect(browser).toBeVisible();
  await expect(form).toBeAttached();
  await page.mouse.click(4, 4);
  await expect(browser).toBeHidden();
  await expect(form).toBeVisible();
});
