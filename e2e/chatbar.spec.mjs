// Chat bar end-to-end: one 52 px row above the transcript, chips, and the "More chat actions" menu.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/chatbar.spec.mjs
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { createVault } from '../server/vault.mjs';

const HOST = 'TEST-PC';
const KEY = `${HOST}:bar-a`;
let dir, server, base;
test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1712, height: 1000 }, screenshot: 'only-on-failure' });

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-chatbar-'));
  const vault = path.join(dir, 'vault');
  fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'vault.json'), JSON.stringify({ path: vault, autoBoards: { enabled: false } }));
  fs.writeFileSync(path.join(dir, 'obsidian.json'), JSON.stringify({ vaults: { a: { path: vault, ts: 1, open: true } } }));
  server = createServer({
    dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions'),
    vault: createVault({ configFile: path.join(dir, 'vault.json'), obsidianConfig: path.join(dir, 'obsidian.json') }),
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const a = { session_id: 'bar-a', cwd: 'C:/work/demo' };
  await hook('UserPromptSubmit', { ...a, prompt: 'Plan the release checklist' });
  const edit = { ...a, tool_name: 'Edit', tool_use_id: 'e1', tool_input: { file_path: 'C:/work/demo/src/app.ts', old_string: 'one', new_string: 'two' } };
  await hook('PreToolUse', edit);
  await hook('PostToolUse', { ...edit, tool_response: { type: 'update' } });
  await hook('AssistantText', { ...a, text: 'Release checklist done.' });
  await hook('Stop', { ...a, last_assistant_message: 'Release checklist done.' });
  await server.flush();
});

test.afterAll(async () => {
  server.closeClients();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

const open = async (page) => {
  const st = { installed: true, signedIn: true, detail: 'ok' };
  await page.route('**/api/connectors', (r) => r.fulfill({ json: [{ id: 'linear', name: 'Linear', icon: 'linear', group: 'Tools', auth: 'oauth', fields: [], actions: [], status: st, multiAccount: false, accounts: [] }] }));
  await page.addInitScript(() => localStorage.setItem('canopy.chatFilter', JSON.stringify({ everywhere: true })));
  await page.goto(`${base}/?chat=${encodeURIComponent(KEY)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
};

test('the bar is one 52 px row above the transcript with its chips', async ({ page }) => {
  await open(page);
  const bar = page.locator('header.aw-chat-head');
  const box = await bar.boundingBox();
  expect(Math.abs(box.height - 52)).toBeLessThanOrEqual(1);
  await expect(bar.locator('.aw-chip-folder')).toHaveText('demo');
  await expect(bar.locator('.aw-chip-state')).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Share or export chat' }).locator('.aw-hdr-label')).toHaveText('Share');
  await expect(bar.locator('.aw-canopy-opener')).toHaveAttribute('aria-controls', 'aw-canopy-panel');
  const scroller = await page.getByRole('log', { name: 'Conversation' }).boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(scroller.y + 0.5);
});

test('More chat actions lists the seven actions, Esc closes it and returns focus', async ({ page }) => {
  await open(page);
  const more = page.getByRole('button', { name: 'More chat actions' });
  await more.click();
  const menu = page.getByRole('menu', { name: 'More chat actions' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Rename', 'Pin to top', 'Files', 'Save to vault', 'Open board card', 'Open in Linear', 'Export chat']);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
});

test('Rename and Files work from the menu and Rename returns focus to the menu button', async ({ page }) => {
  await open(page);
  const more = page.getByRole('button', { name: 'More chat actions' });
  await more.click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(page.getByRole('textbox', { name: 'Chat title' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await more.click();
  await page.getByRole('menuitem', { name: 'Files' }).click();
  await expect(page.getByRole('dialog', { name: 'Files changed' })).toBeVisible();
});

test('Save to vault opens its dialog from the menu', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'More chat actions' }).click();
  await page.getByRole('menuitem', { name: 'Save to vault' }).click();
  await expect(page.getByRole('dialog', { name: /Save chat to/ })).toBeVisible();
});
