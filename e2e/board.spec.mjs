// Board lane end-to-end tests: Kanban board in an Obsidian vault and the Obsidian link.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/board.spec.mjs
// Each run makes a scratch vault and events folder under the OS temp dir and serves the built app on a free port.
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { createVault } from '../server/vault.mjs';

// The app names Mod as ⌘ on macOS and Ctrl+ elsewhere (web/src/shortcuts.ts formatKeys).
const MOD = process.platform === 'darwin' ? '⌘' : 'Ctrl+';
const KEY_HOST = 'TEST-PC';
const SID = 'e2e-board-session';
const KEY = `${KEY_HOST}:${SID}`;
const BOARD = 'Canopy/Boards/E2E Board.md';
let dir, server, base;
test.describe.configure({ mode: 'serial' });
test.setTimeout(60_000);

// The page polls boards every 5 s. A plain writeFileSync truncates first, so a poll can read an empty board; swap the file in whole instead.
function writeAtomic(abs, text) {
  const tmp = `${abs}.tmp`;
  fs.writeFileSync(tmp, text);
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, abs); return; } catch (e) {
      if (i >= 50 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

const boardText = [
  '---', 'title: E2E Board', 'aliases: [E2E Board]', 'kanban-plugin: basic', '---', '',
  '## Backlog', '', '- [ ] First card', '- [ ] Second card · [[Team Notes]]', '- [ ] Tagged card #docs @{2030-01-15}', '', '',
  '## Done', '', '**Complete**', '- [x] Shipped', '', '',
  '%% kanban:settings', '```', '{"kanban-plugin":"basic","list-collapse":[false,false]}', '```', '%%', '',
].join('\r\n');

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-board-'));
  const vault = path.join(dir, 'vault');
  fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
  fs.mkdirSync(path.join(vault, 'Canopy', 'Boards'), { recursive: true });
  fs.writeFileSync(path.join(vault, BOARD), boardText);
  fs.writeFileSync(path.join(vault, 'Team Notes.md'), `---\ntitle: Team Notes\n---\n\nRelease plan for the team. Chat: ?chat=${encodeURIComponent(KEY)}\n`);
  // Auto boards off: the server's 10 s auto-board timer would add Canopy/Boards/Auto/demo.md for the seeded chat, and ?view=board would open it instead of E2E Board on a slow run.
  fs.writeFileSync(path.join(dir, 'vault.json'), JSON.stringify({ path: vault, autoBoards: { enabled: false } }));
  fs.writeFileSync(path.join(dir, 'obsidian.json'), JSON.stringify({ vaults: { a: { path: vault, ts: 1, open: true } } }));
  server = createServer({
    dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions'),
    vault: createVault({ configFile: path.join(dir, 'vault.json'), obsidianConfig: path.join(dir, 'obsidian.json') }),
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/hooks/UserPromptSubmit`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': KEY_HOST },
    body: JSON.stringify({ session_id: SID, cwd: 'C:/work/demo', prompt: 'Plan the team release' }),
  });
});

test.afterAll(async () => {
  server.closeClients();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

const fileText = () => fs.readFileSync(path.join(dir, 'vault', BOARD), 'utf8');
const vaultDir = () => path.join(dir, 'vault');
const relinkVault = async () => {
  const v = vaultDir();
  const put = (path) => fetch(`${base}/api/vault`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path }) });
  await put(null);
  await put(v);
  await expect.poll(async () => path.resolve((await (await fetch(`${base}/api/vault`)).json()).path ?? ''), { timeout: 10_000 }).toBe(path.resolve(v));
};


/** Delete lives in the card menu with Move to and Archive. */
async function deleteByMenu(page, label) {
  await page.getByRole('button', { name: `Card actions for ${label}` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
}

test('board page opens from the sidebar and shows the vault board', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await page.locator('[data-nav-id="board"]').click();
  await expect(page).toHaveURL(/view=board/);
  await expect(page.getByRole('heading', { name: 'E2E Board' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Backlog' }).getByRole('listitem')).toHaveCount(3);
});

test('keyboard move writes the card to the next list in the markdown file', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  const card = page.getByRole('listitem').filter({ hasText: 'First card' });
  await card.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect.poll(() => /## Done[\s\S]*- \[x\] First card/.test(fileText())).toBe(true);
  expect(fileText()).toContain('\r\n');
  expect(fileText()).toContain('%% kanban:settings');
});

test('add card writes to the file', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await page.getByRole('region', { name: /^Backlog/ }).getByRole('button', { name: 'Add card' }).first().click();
  await page.getByLabel('New card text').fill('Added from e2e');
  await page.keyboard.press('Enter');
  await expect.poll(() => fileText().includes('- [ ] Added from e2e')).toBe(true);
});

test('Escape cancels a card edit without saving', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await page.getByRole('listitem').filter({ hasText: 'Added from e2e' }).locator('.bd-card-title').dblclick();
  await page.getByLabel('Card text', { exact: true }).fill('Should not save');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Card text', { exact: true })).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(fileText()).not.toContain('Should not save');
  expect(fileText()).toContain('Added from e2e');
});

test('tags and due dates show as chips and a tag chip filters the board', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-02T12:00:00') });
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  const card = page.getByRole('listitem').filter({ hasText: 'Tagged card' });
  await expect(card.locator('.bd-card-title')).toHaveText('Tagged card');
  await expect(card.getByLabel('Due Jan 15, 2030', { exact: true })).toBeVisible();
  await expect(card.locator('.bd-due')).toHaveText('Jan 15, 2030');
  await card.getByRole('button', { name: 'Tag docs, filter by tag' }).click();
  await expect(page.getByRole('list', { name: 'Backlog' }).getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Backlog' }).getByRole('listitem')).toHaveCount(3);
  await page.clock.runFor(0);
});

test('Escape cancels a keyboard move and leaves the file alone', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  const before = fileText();
  await page.getByRole('listitem').filter({ hasText: 'Tagged card' }).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('list', { name: 'Backlog' }).getByRole('listitem').filter({ hasText: 'Tagged card' })).toHaveCount(1);
  await expect(page.getByRole('listitem').filter({ hasText: 'Tagged card' })).toBeFocused();
  await page.waitForTimeout(800);
  expect(fileText()).toBe(before);
});

test('a save after an Obsidian edit merges both changes', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await expect(page.getByRole('list', { name: 'Backlog' })).toBeVisible();
  writeAtomic(path.join(dir, 'vault', BOARD), fileText().replace('- [ ] Second card', '- [ ] From Obsidian\r\n- [ ] Second card'));
  await page.getByRole('region', { name: /^Backlog/ }).getByRole('button', { name: 'Add card' }).first().click();
  await page.getByLabel('New card text').fill('Local add');
  await page.keyboard.press('Enter');
  await expect.poll(() => fileText().includes('- [ ] Local add') && fileText().includes('- [ ] From Obsidian')).toBe(true);
  await expect(page.getByRole('listitem').filter({ hasText: 'From Obsidian' })).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: 'Merged your edits' })).toBeVisible();
});

test('card drawer edits title, tag and due date in the markdown file, Escape returns focus', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2030-02-10T12:00:00'));
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  const card = page.getByRole('listitem').filter({ hasText: 'Second card' });
  await card.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Card details' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Card title')).toBeFocused();
  expect(await dialog.getByLabel('Card title').evaluate((t) => [t.selectionStart, t.selectionEnd, t.value.length].join())).toMatch(/^(\d+),\1,\1$/);
  await dialog.getByLabel('Card title').fill('Second card renamed');
  await page.keyboard.press('Enter');
  await dialog.getByLabel('Add tag, Enter adds').fill('release');
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: /^Due date/ }).click();
  await page.getByRole('button', { name: 'Fri Feb 01 2030' }).click();
  const line = () => fileText().split('\r\n').find((l) => l.includes('Second card renamed')) ?? '';
  await expect.poll(() => ['- [ ] ', '[[Team Notes]]', '#release', '@{2030-02-01}'].every((t) => line().includes(t))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('listitem').filter({ hasText: 'Second card renamed' })).toBeFocused();
});

test('drawer description keeps card tokens and a backdrop click saves the draft', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await page.getByRole('listitem').filter({ hasText: 'Tagged card' }).locator('.bd-card-title').click();
  const dialog = page.getByRole('dialog', { name: 'Card details' });
  await dialog.getByLabel('Card description').fill('See [[Team Notes]] first');
  await page.mouse.click(5, 450);
  await expect(dialog).toHaveCount(0);
  await expect.poll(fileText).toMatch(/- \[ \] Tagged card #docs @\{2030-01-15\}\r\n(    updated:: \d{4}-\d{2}-\d{2}\r\n)?    See \[\[Team Notes\]\] first/);
});

test('archive done cards writes the Obsidian archive section and restore brings a card back', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await page.getByRole('button', { name: 'List actions for Done' }).click();
  await page.getByRole('menuitem', { name: 'Archive done cards' }).click();
  await expect.poll(fileText).toMatch(/\*\*\*\r\n\r\n## Archive\r\n\r\n(?:[ \t]+\S+:: .*\r\n|- \[x\] .*\r\n)*- \[x\] Shipped/);
  expect(fileText().indexOf('## Archive')).toBeLessThan(fileText().indexOf('%% kanban:settings'));
  await page.getByRole('button', { name: 'Board menu' }).click();
  await page.getByRole('menuitem', { name: /^Archived cards \(\d+\)/ }).click();
  const panel = page.getByRole('dialog');
  await panel.getByRole('button', { name: /^Restore to list/ }).click();
  await page.getByRole('menuitemradio', { name: 'Backlog' }).click();
  await panel.getByRole('button', { name: 'Restore Shipped' }).click();
  await expect.poll(() => /## Backlog[\s\S]*- \[x\] Shipped[\s\S]*## Done/.test(fileText())).toBe(true);
  expect(fileText()).not.toMatch(/## Archive[\s\S]*Shipped/);
});

test('undo puts archived cards back in their list, and an open card stays unchecked in the archive', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await page.getByRole('listitem').filter({ hasText: 'Second card' }).locator('.bd-card-title').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive' }).click();
  await expect.poll(() => /## Archive[\s\S]*- \[ \] .*Second card/.test(fileText())).toBe(true);
  await page.locator('.bd-notice').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => /## Backlog[\s\S]*- \[ \] .*Second card[\s\S]*## Done/.test(fileText()) &&!/## Archive[\s\S]*Second card/.test(fileText())).toBe(true);
});

test('arrow keys move focus between cards and lists, and C adds a card to the focused list', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  const backlog = page.getByRole('list', { name: 'Backlog' }).getByRole('listitem');
  await backlog.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(backlog.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(backlog.last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(backlog.first()).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(backlog.first()).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  const done = page.getByRole('list', { name: 'Done' }).getByRole('listitem');
  await expect(done.first()).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(backlog.first()).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(done.first()).toBeFocused();
  await page.keyboard.press('c');
  const input = page.getByRole('region', { name: /^Done/ }).getByLabel('New card text');
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(input).toHaveCount(0);
  await expect(done.first()).toBeFocused();
  await page.keyboard.press('c');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await input.fill('Added with C');
  await page.keyboard.press('Enter');
  await expect.poll(() => /## Done[\s\S]*- \[x\] Added with C/.test(fileText())).toBe(true);
});

test('the undo toast stays while focused and Ctrl+Z undoes the archive', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await page.getByRole('listitem').filter({ hasText: 'Second card' }).locator('.bd-card-title').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive' }).click();
  await expect.poll(() => /## Archive[\s\S]*Second card/.test(fileText())).toBe(true);
  const undo = page.locator('.bd-notice').getByRole('button', { name: 'Undo' });
  await undo.focus();
  await page.waitForTimeout(9000);
  await expect(undo).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => /## Backlog[\s\S]*- \[ \] .*Second card[\s\S]*## Done/.test(fileText()) && !/## Archive[\s\S]*Second card/.test(fileText())).toBe(true);
});

test('Delete on a focused card removes it and Ctrl+Z brings it back', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  const card = page.getByRole('listitem').filter({ hasText: 'Second card' });
  await card.focus();
  await page.keyboard.press('Delete');
  await expect.poll(() => fileText().includes('Second card')).toBe(false);
  await expect(page.getByRole('listitem').filter({ hasText: 'Tagged card' })).toBeFocused();
  await expect(page.locator('.bd-notice').filter({ hasText: 'Deleted 1 card.' })).toBeVisible();
  // One announcement: the board live region names the card; the toast is not a second live region.
  await expect(page.locator('[aria-live], [role=status]').filter({ hasText: /Deleted/ })).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => /## Backlog[\s\S]*- \[ \] .*Second card[\s\S]*## Done/.test(fileText())).toBe(true);
  // Ctrl+Z comes through a window event; focus still lands on the restored card, and the live text names it.
  await expect(page.getByRole('listitem').filter({ hasText: 'Second card' })).toBeFocused();
  await expect(page.locator('.bd-live')).toHaveText(/^Restored Second card/);
});

test('Delete in the card drawer is announced from a live region outside the inert app root', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await page.getByRole('listitem').filter({ hasText: 'Second card' }).locator('.bd-card-title').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect.poll(() => fileText().includes('Second card')).toBe(false);
  await expect(page.locator('.bd-live')).toHaveText(/^Deleted /);
  await expect(page.locator('#root .bd-live')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => fileText().includes('Second card')).toBe(true);
});

test('a card made of one note link shows and renames through the link label', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await page.getByRole('region', { name: /^Backlog/ }).getByRole('button', { name: 'Add card' }).first().click();
  await page.getByLabel('New card text').fill('[[Team Notes|Release notes]]');
  await page.keyboard.press('Enter');
  await expect.poll(() => fileText().includes('- [ ] [[Team Notes|Release notes]]')).toBe(true);
  await page.keyboard.press('Escape');
  await page.getByRole('listitem').filter({ hasText: 'Release notes' }).click({ position: { x: 40, y: 12 } });
  const title = page.getByRole('dialog').getByLabel('Card title');
  await expect(title).toHaveValue('Release notes');
  await title.fill('Team release notes');
  await title.press('Enter');
  await expect.poll(() => fileText().includes('- [ ] [[Team Notes|Team release notes]]')).toBe(true);
});

test('settings shows the linked vault', async ({ page }) => {
  await page.goto(`${base}/?view=settings&section=vault`);
  await expect(page.getByText('Linked to vault')).toBeVisible();
});

test('palette finds a vault note', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await page.getByRole('button', { name: `Search ${MOD}K` }).click();
  await page.getByRole('combobox', { name: 'Command palette' }).fill('release plan');
  await expect(page.getByRole('option', { name: /Team Notes/ })).toBeVisible({ timeout: 15_000 });
});

test('palette finds a board card and choosing it opens the card drawer', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await page.getByRole('button', { name: `Search ${MOD}K` }).click();
  await page.getByRole('combobox', { name: 'Command palette' }).fill('tagged card');
  const hit = page.getByRole('option', { name: /^Tagged card/ });
  await expect(hit).toBeVisible();
  await expect(page.getByRole('listbox').getByText('Cards', { exact: true })).toBeVisible();
  await hit.click();
  await expect(page).toHaveURL(/view=board/);
  await expect(page.getByRole('dialog', { name: 'Card details: Tagged card' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listitem').filter({ hasText: 'Tagged card' })).toBeFocused();
});

test('palette shows a Kanban board note by its lists and opens it in Canopy', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await page.getByRole('button', { name: `Search ${MOD}K` }).click();
  await page.getByRole('combobox', { name: 'Command palette' }).fill('e2e board');
  const hit = page.getByRole('option', { name: /E2E Board/ });
  await expect(hit).toContainText('Kanban board: Backlog, Done');
  await hit.click();
  await expect(page).toHaveURL(/view=board&board=Canopy%2FBoards%2FE2E%20Board\.md/);
  await expect(page.getByRole('heading', { name: 'E2E Board' })).toBeFocused();
});

test('a card hit still opens the right card after Obsidian adds a card above it', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await page.getByRole('button', { name: `Search ${MOD}K` }).click();
  await page.getByRole('combobox', { name: 'Command palette' }).fill('tagged card');
  const hit = page.getByRole('option', { name: /^Tagged card/ });
  await expect(hit).toBeVisible();
  const before = fileText();
  writeAtomic(path.join(dir, 'vault', BOARD), before.replace('## Backlog\r\n\r\n', '## Backlog\r\n\r\n- [ ] Added in Obsidian\r\n'));
  expect(fileText()).toContain('- [ ] Added in Obsidian\r\n- [ ] ');
  await hit.click();
  await expect(page.getByRole('dialog', { name: 'Card details: Tagged card' })).toBeVisible();
  await page.keyboard.press('Escape');
  writeAtomic(path.join(dir, 'vault', BOARD), fileText().replace('- [ ] Added in Obsidian\r\n', ''));
});

test('chat header shows mentions and saves the chat to a note', async ({ page }) => {
  // Below about 1366 px the Canopy panel overlays the chat header (lead's layout), so test at the desktop width.
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(`${base}/?chat=${encodeURIComponent(KEY)}`);
  await expect(page.getByRole('button', { name: /1 vault note mentions this chat/ })).toBeVisible();
  await page.getByRole('button', { name: 'More chat actions' }).click();
  await page.getByRole('menuitem', { name: 'Save to vault' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => fs.readdirSync(path.join(dir, 'vault', 'Canopy', 'Chats')).length).toBe(1);
});

test('with no vault linked, the chat header shows no vault or board button at all', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(`${base}/?chat=${encodeURIComponent(KEY)}`);
  await page.getByRole('button', { name: 'More chat actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Open board card' })).toBeEnabled();
  await page.keyboard.press('Escape');
  const r = await fetch(`${base}/api/vault`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: null }) });
  expect(r.ok).toBe(true);
  try {
    const vaultRead = page.waitForResponse((res) => res.url().endsWith('/api/vault'));
    await page.goto(`${base}/?chat=${encodeURIComponent(KEY)}`);
    await vaultRead;
    await expect(page.getByRole('log', { name: 'Conversation' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Add to board|Link a vault|Save to vault/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'More chat actions' }).click();
    await expect(page.getByRole('menuitem', { name: /Open board card|Link a vault|Save to vault/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
  } finally {
    await relinkVault();
    await server.flush();
  }
});

test('palette rows for two boards with the same title show where each board lives', async ({ page }) => {
  const twin = path.join(dir, 'vault', 'Twins');
  fs.mkdirSync(path.join(twin, 'Home'), { recursive: true });
  fs.mkdirSync(path.join(twin, 'Work'), { recursive: true });
  for (const f of ['Home', 'Work']) fs.writeFileSync(path.join(twin, f, 'Plans.md'), ['---', 'title: Plans', 'kanban-plugin: basic', '---', '', '## Ideas', '', `- [ ] Zebra ${f.toLowerCase()} idea`, '', ''].join('\n'));
  try {
    await page.goto(`${base}/?view=home`);
    await page.getByRole('button', { name: `Search ${MOD}K` }).click();
    await page.getByRole('combobox', { name: 'Command palette' }).fill('zebra');
    const cards = page.getByRole('option').filter({ hasText: /Zebra .* idea/ });
    await expect(cards).toHaveCount(2);
    await expect(cards.filter({ hasText: 'Twins/Home/Plans · Ideas' })).toHaveCount(1);
    await expect(cards.filter({ hasText: 'Twins/Work/Plans · Ideas' })).toHaveCount(1);
  } finally {
    fs.rmSync(twin, { recursive: true, force: true });
  }
});

test('the card with an open drawer is marked current until the drawer closes', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  const card = page.getByRole('listitem').filter({ hasText: 'Tagged card' });
  await expect(card).toBeVisible();
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Card details: Tagged card' })).toBeVisible();
  await expect(card).toHaveAttribute('aria-current', 'true');
  await expect(card).toHaveClass(/is-open/);
  await page.keyboard.press('Escape');
  await expect(card).not.toHaveAttribute('aria-current', 'true');
});

// 1.4.11: a control's border needs 3:1 against both its own fill and what is behind it (ancestor fills composited over the page).
const borderRatio = (page, sel) => page.evaluate((s) => {
  const rgba = (c) => { const m = c.match(/[\d.]+/g).map(Number); const v = c.startsWith('color(') ? m.slice(0, 3).map((x) => x * 255) : m.slice(0, 3); return [...v, m[3] ?? 1]; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (x, y) => { const a = lum(x), b = lum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  const el = document.querySelector(s);
  const chain = [];
  for (let n = el.parentElement; n; n = n.parentElement) chain.unshift(rgba(getComputedStyle(n).backgroundColor));
  const over = (base, [r, g, b, a]) => [r * a + base[0] * (1 - a), g * a + base[1] * (1 - a), b * a + base[2] * (1 - a)];
  const behind = chain.reduce(over, [0, 0, 0]);
  const fill = over(behind, rgba(getComputedStyle(el).backgroundColor));
  const border = over(behind, rgba(getComputedStyle(el).borderTopColor));
  return Math.min(ratio(border, behind), ratio(border, fill));
}, sel);

test('board, drawer and vault settings fields have a border at 3:1 or more', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await expect(page.locator('.bd-search')).toBeVisible();
  expect(await borderRatio(page, '.bd-search')).toBeGreaterThanOrEqual(3);
  await page.getByRole('listitem').filter({ hasText: 'Tagged card' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: /Card details/ })).toBeVisible();
  expect(await borderRatio(page, '.bd-detail-area')).toBeGreaterThanOrEqual(3);
  expect(await borderRatio(page, '.bd-detail-select')).toBeGreaterThanOrEqual(3);
  await page.goto(`${base}/?view=settings&section=vault`);
  await expect(page.getByRole('textbox', { name: 'Vault folder path' })).toBeVisible();
  expect(await borderRatio(page, 'input[aria-label="Vault folder path"]')).toBeGreaterThanOrEqual(3);
});

// Text contrast for any computed color (oklch included): paint it on a canvas and read the pixel.
const textRatio = (page, sel) => page.evaluate((s) => {
  const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const over = (base, [r, g, b, a]) => [r * a + base[0] * (1 - a), g * a + base[1] * (1 - a), b * a + base[2] * (1 - a)];
  return [...document.querySelectorAll(s)].map((el) => {
    const chain = [];
    for (let n = el; n; n = n.parentElement) chain.unshift(rgba(getComputedStyle(n).backgroundColor));
    const bg = chain.reduce(over, [255, 255, 255]);
    const fg = over(bg, rgba(getComputedStyle(el).color));
    const a = lum(fg), b = lum(bg);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}, sel);

test('in the light theme, tag and due chips read at 4.5:1 and fields keep a 3:1 border', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('.bd-tag').first()).toBeVisible();
  for (const r of await textRatio(page, '.bd-tag, .bd-due')) expect(r).toBeGreaterThanOrEqual(4.5);
  expect(await borderRatio(page, '.bd-search')).toBeGreaterThanOrEqual(3);
  await page.goto(`${base}/?view=settings&section=vault`);
  await expect(page.getByRole('textbox', { name: 'Vault folder path' })).toBeVisible();
  expect(await borderRatio(page, 'input[aria-label="Vault folder path"]')).toBeGreaterThanOrEqual(3);
});

// Runs last: it unlinks the vault.
test('with no vault linked, palette, settings and board name the detected vault and the board links it in one click', async ({ page }) => {
  const r = await fetch(`${base}/api/vault`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: null }) });
  expect(r.ok).toBe(true);
  await page.goto(`${base}/?view=settings&section=vault`);
  await expect(page.getByRole('status').filter({ hasText: 'vault detected, not linked.' })).toBeVisible();
  await expect(page.getByText('Open in Obsidian')).toHaveCount(0);
  await page.goto(`${base}/?view=home`);
  await page.getByRole('button', { name: `Search ${MOD}K` }).click();
  await page.getByRole('combobox', { name: 'Command palette' }).fill('vault');
  await expect(page.getByRole('option', { name: /Link vault to search notes/ })).toContainText('vault detected, not linked');

  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await expect(page.getByRole('heading', { name: 'vault detected, not linked' })).toBeVisible();
  await expect(page.getByText('Open in Obsidian')).toHaveCount(0);
  const vaults = page.getByRole('list', { name: 'Vaults Obsidian knows on this PC' });
  await vaults.getByRole('button', { name: /vault/ }).click();
  await expect(page.getByRole('heading', { name: 'E2E Board' })).toBeFocused();
  await expect(page.getByRole('list', { name: 'Backlog' }).getByRole('listitem').first()).toBeVisible();
});

test('a failed vault lookup says so and offers to look again', async ({ page }) => {
  await fetch(`${base}/api/vault`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: null }) });
  let fail = true;
  await page.route('**/api/vault/known', (route) => (fail ? route.fulfill({ status: 500, body: '{}' }) : route.continue()));
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await expect(page.getByRole('alert').filter({ hasText: 'Could not look for Obsidian vaults' })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Look again' }).click();
  await expect(page.getByRole('list', { name: 'Vaults Obsidian knows on this PC' })).toBeVisible();
});

test('settings Detected vaults links a vault with a visible Link action', async ({ page }) => {
  await fetch(`${base}/api/vault`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: null }) });
  await page.goto(`${base}/?view=settings&section=vault`);
  await expect(page.getByRole('status').filter({ hasText: 'vault detected, not linked.' })).toBeVisible();
  const row = page.getByRole('list', { name: 'Detected vaults' }).getByRole('listitem').filter({ hasText: /vault/ });
  await row.getByRole('button', { name: /^Link / }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Linked to vault' })).toBeVisible();
  await expect(row).toContainText('Linked');
  await expect(row).toHaveAttribute('aria-current', 'true');
});

test('the card menu moves a card by keyboard and focus follows the card; End reaches Delete', async ({ page }) => {
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  const card = () => page.getByRole('listitem').filter({ hasText: 'Tagged card' });
  await page.getByRole('button', { name: 'Card actions for Tagged card' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await expect(page.getByRole('menu').getByRole('menuitem').last()).toHaveText('Delete');
  const last = await page.getByRole('menu').getByRole('menuitem').last().getAttribute('id');
  await expect(page.getByRole('menu')).toHaveAttribute('aria-activedescendant', last);
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'Done' }).getByRole('listitem').filter({ hasText: 'Tagged card' })).toHaveCount(1);
  await expect(card()).toBeFocused();
  await expect.poll(fileText).toMatch(/## Done[\s\S]*- \[[ x]\] Tagged card/);
});

test('Notes and Cards stay in the palette when many chats match', async ({ page }) => {
  for (let i = 0; i < 55; i++) {
    await fetch(`${base}/hooks/UserPromptSubmit`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': KEY_HOST },
      body: JSON.stringify({ session_id: `e2e-many-${i}`, cwd: 'C:/work/demo', prompt: `Release plan draft ${i}` }),
    });
  }
  await page.goto(`${base}/?view=home`);
  await page.getByRole('button', { name: `Search ${MOD}K` }).click();
  await page.getByRole('combobox', { name: 'Command palette' }).fill('release plan');
  await expect(page.getByRole('option', { name: /Team Notes/ })).toBeAttached();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(50);
});

test('the palette highlight stays on a note when message hits arrive above it', async ({ page }) => {
  const hit = { ts: '2026-11-02T00:00:00.000Z', kind: 'you', snippet: 'Plan the team release', match: [0, 4] };
  const chat = { key: KEY, host: KEY_HOST, session_id: SID, cwd: 'C:/work/demo', title: 'Plan the team release', last: hit.ts, count: 1, hits: [hit] };
  await page.route('**/api/search?**', async (route) => {
    await new Promise((r) => setTimeout(r, 4000));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ q: 'team release', chats: [chat], total: 1 }) });
  });
  await page.goto(`${base}/?view=home`);
  await page.getByRole('button', { name: `Search ${MOD}K` }).click();
  await page.getByRole('combobox', { name: 'Command palette' }).fill('team release');
  const note = page.getByRole('option', { name: /^Team Notes Release/ });
  await expect(note).toBeAttached();
  await note.hover();
  await expect(note).toHaveAttribute('aria-selected', 'true');
  // The search route answers after 4 s on purpose; a slow runner adds the debounce and render on top.
  await expect(page.getByRole('listbox').getByText(/^In messages/)).toBeVisible({ timeout: 15_000 });
  await expect(note).toHaveAttribute('aria-selected', 'true');
});

test('a three-list board fits at 1600 px with Add list in full and no scroll cue', async ({ page }) => {
  const wide = 'Canopy/Boards/Wide Board.md';
  const lists = ['Next', 'In progress', 'Done'].flatMap((t) => [`## ${t}`, '', `- [ ] ${t} card`, '', '']);
  fs.writeFileSync(path.join(dir, 'vault', wide), ['---', 'kanban-plugin: basic', '---', '', ...lists].join('\n'));
  try {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(wide)}`);
    await expect(page.getByRole('list', { name: 'Done' })).toBeVisible();
    const [add, cols] = await Promise.all([page.locator('.bd-col-new').boundingBox(), page.locator('.bd-columns').boundingBox()]);
    expect(add.x + add.width).toBeLessThanOrEqual(cols.x + cols.width);
    await expect(page.getByRole('button', { name: 'Scroll lists right' })).toHaveCount(0);
    await page.setViewportSize({ width: 760, height: 900 });
    await expect(page.getByRole('button', { name: 'Scroll lists right' })).toBeVisible();
  } finally {
    fs.rmSync(path.join(dir, 'vault', wide));
  }
});

test('prose between cards stays between the same cards after a card moves', async ({ page }) => {
  const notes = 'Canopy/Boards/Notes Board.md';
  const src = ['---', 'kanban-plugin: basic', '---', '', '## Next', '', '- [ ] Alpha', '', 'Waiting on Sam below', '', '- [ ] Beta', '', '', '## Done', '', '- [x] Gamma', '', ''].join('\n');
  fs.writeFileSync(path.join(dir, 'vault', notes), src);
  try {
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(notes)}`);
    await page.getByRole('button', { name: 'Card actions for Gamma' }).click();
    await page.getByRole('menuitem', { name: 'Next' }).click();
    await expect(page.getByRole('list', { name: 'Next' }).getByRole('listitem')).toHaveCount(3);
    await expect.poll(() => fs.readFileSync(path.join(dir, 'vault', notes), 'utf8')).toContain('- [ ] Alpha\n\nWaiting on Sam below\n\n- [ ] Beta\n- [ ] Gamma\n');
  } finally {
    fs.rmSync(path.join(dir, 'vault', notes));
  }
});

test('prose stays above the card below it when a card moves above that card', async ({ page }) => {
  const notes = 'Canopy/Boards/Anchor Board.md';
  const src = ['---', 'kanban-plugin: basic', '---', '', '## Next', '', '- [ ] Alpha', '', 'Waiting on Sam below', '', '- [ ] Beta', '', ''].join('\n');
  const read = () => fs.readFileSync(path.join(dir, 'vault', notes), 'utf8');
  fs.writeFileSync(path.join(dir, 'vault', notes), src);
  try {
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(notes)}`);
    const next = page.getByRole('list', { name: 'Next' }).getByRole('listitem');
    await next.last().focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Space');
    await expect(next.first()).toContainText('Beta');
    await expect.poll(read).toContain('## Next\n\nWaiting on Sam below\n\n- [ ] Beta\n- [ ] Alpha\n');
  } finally {
    fs.rmSync(path.join(dir, 'vault', notes));
  }
});

test('live text names a link card by its label, toast Undo puts focus on the restored card, card buttons hit 32 px', async ({ page }) => {
  const notes = 'Canopy/Boards/Label Board.md';
  const src = ['---', 'kanban-plugin: basic', '---', '', '## Next', '', '- [ ] Setup · [[Home Setup#Notes|Source needed]]', '- [ ] Second', '', ''].join('\n');
  fs.writeFileSync(path.join(dir, 'vault', notes), src);
  try {
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(notes)}`);
    const live = page.locator('.bd-live');
    const first = page.getByRole('list', { name: 'Next' }).getByRole('listitem').first();
    await first.focus();
    await page.keyboard.press('Space');
    await expect(live).toHaveText(/^Picked up Setup\./);
    await page.keyboard.press('Escape');
    for (const name of ['Card actions for Setup']) {
      const hit = await page.getByRole('button', { name }).evaluate((b) => { const r = b.getBoundingClientRect(); const a = getComputedStyle(b, '::after'); return [r.width - parseFloat(a.left) - parseFloat(a.right), r.height - parseFloat(a.top) - parseFloat(a.bottom)]; });
      expect(hit[0]).toBeGreaterThanOrEqual(32);
      expect(hit[1]).toBeGreaterThanOrEqual(32);
      // The whole hit box answers clicks: the list scroller does not clip the first card's buttons.
      expect(await page.getByRole('button', { name }).evaluate((b) => {
        const r = b.getBoundingClientRect(); const a = getComputedStyle(b, '::after'); const x = (r.left + r.right) / 2;
        return [r.top + parseFloat(a.top) + 1, r.bottom - parseFloat(a.bottom) - 1].every((y) => document.elementFromPoint(x, y)?.closest('button') === b);
      })).toBe(true);
    }
    await deleteByMenu(page, 'Second');
    await expect(live).toHaveText(`Deleted Second. ${MOD}Z undoes it.`);
    await page.locator('.bd-notice').getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('[data-card-id]').filter({ hasText: 'Second' })).toBeFocused();
  } finally {
    fs.rmSync(path.join(dir, 'vault', notes));
  }
});

test('deleting the card below some prose can be undone, and after the delete a new card goes above that prose', async ({ page }) => {
  const notes = 'Canopy/Boards/Tail Board.md';
  const src = ['---', 'kanban-plugin: basic', '---', '', '## Next', '', '- [ ] One', '', 'Keep me', '', '- [ ] Two', '', ''].join('\n');
  const read = () => fs.readFileSync(path.join(dir, 'vault', notes), 'utf8');
  fs.writeFileSync(path.join(dir, 'vault', notes), src);
  try {
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(notes)}`);
    await deleteByMenu(page, 'Two');
    await expect.poll(read).not.toContain('Two');
    await page.locator('.bd-notice').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(read).toContain('- [ ] One\n\nKeep me\n\n- [ ] Two\n');
    await deleteByMenu(page, 'Two');
    await expect.poll(read).toContain('- [ ] One\n\nKeep me\n');
    await expect.poll(read).not.toContain('Two');
    await page.getByRole('region', { name: /^Next/ }).getByRole('button', { name: 'Add card' }).first().click();
    await page.getByLabel('New card text').fill('Three');
    await page.keyboard.press('Enter');
    await expect.poll(read).toMatch(/- \[ \] One\n- \[ \] Three\n(    updated:: \d{4}-\d{2}-\d{2}\n)?\nKeep me\n/);
  } finally {
    fs.rmSync(path.join(dir, 'vault', notes));
  }
});

test('a click on the last word of a long card title opens the card, never a hover button', async ({ page }) => {
  const notes = 'Canopy/Boards/Long Title Board.md';
  const long = 'Review the release checklist with the whole team before the morning standup and write down every open question';
  fs.writeFileSync(path.join(dir, 'vault', notes), ['---', 'kanban-plugin: basic', '---', '', '## Next', '', `- [ ] ${long}`, '', ''].join('\n'));
  try {
    for (const width of [1600, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${base}/?view=board&board=${encodeURIComponent(notes)}`);
      const card = page.getByRole('list', { name: 'Next' }).getByRole('listitem').first();
      await card.hover();
      const boxes = await card.evaluate((c) => {
        const t = c.querySelector('.bd-card-title');
        const text = [...t.childNodes].find((n) => n.nodeType === 3);
        const words = [];
        for (const m of text.data.matchAll(/\S+/g)) {
          const r = document.createRange(); r.setStart(text, m.index); r.setEnd(text, m.index + m[0].length);
          const b = r.getBoundingClientRect(); if (b.width && b.bottom <= t.getBoundingClientRect().bottom) words.push({ x: b.left + b.width / 2, y: b.top + b.height / 2, top: b.top, right: b.right });
        }
        const hits = [...c.querySelectorAll('.bd-card-more')].map((b) => {
          const r = b.getBoundingClientRect(); const a = getComputedStyle(b, '::after');
          return { left: r.left + parseFloat(a.left), right: r.right - parseFloat(a.right), top: r.top + parseFloat(a.top), bottom: r.bottom - parseFloat(a.bottom) };
        });
        const firstTop = words[0].top;
        const lineEnd = words.filter((w) => Math.abs(w.top - firstTop) < 2).pop();
        const covered = words.filter((w) => hits.some((h) => w.x >= h.left && w.x <= h.right && w.y >= h.top && w.y <= h.bottom)).length;
        return { lineEnd, covered, under: words.filter((w) => document.elementFromPoint(w.x, w.y)?.closest('button')).length };
      });
      expect(boxes.covered).toBe(0);
      expect(boxes.under).toBe(0);
      await page.mouse.click(boxes.lineEnd.x, boxes.lineEnd.y);
      await expect(page.getByRole('dialog', { name: /^Card details: Review the release checklist/ })).toBeVisible();
      await page.keyboard.press('Escape');
    }
  } finally {
    fs.rmSync(path.join(dir, 'vault', notes));
    await page.setViewportSize({ width: 1280, height: 720 });
  }
});

test('the board switcher tells two same-titled boards apart by folder, with no cut text', async ({ page }) => {
  await relinkVault();
  const twins = ['Projects/Home Setup/Twin Board.md', '10 Hub/Life/Home Setup/Twin Board.md', '10 Hub/Life/Home Setup/Twin Board 2.md'];
  for (const t of twins) { fs.mkdirSync(path.join(dir, 'vault', path.dirname(t)), { recursive: true }); fs.writeFileSync(path.join(dir, 'vault', t), ['---', 'title: Twin Board', 'kanban-plugin: basic', '---', '', '## Next', '', '- [ ] One', '', ''].join('\n')); }
  try {
    await expect.poll(async () => {
      const { boards } = await (await fetch(`${base}/api/boards`)).json();
      return boards?.filter((b) => b.title === 'Twin Board').length ?? 0;
    }, { timeout: 15_000 }).toBe(3);
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
    await page.getByRole('button', { name: 'Switch board' }).click();
    await expect(page.getByRole('menuitemradio', { name: /Twin Board/ })).toHaveCount(3, { timeout: 15_000 });
    for (const t of twins) {
      const where = t.startsWith('10 Hub') ? t.replace(/\.md$/, '') : path.posix.dirname(t);
      const row = page.getByRole('menuitemradio', { name: /Twin Board/ }).filter({ hasText: new RegExp(`· ${where}$`) });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('1 card · ');
      expect(await row.locator('span.block').last().evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    }
  } finally {
    fs.rmSync(path.join(dir, 'vault', 'Projects'), { recursive: true });
    fs.rmSync(path.join(dir, 'vault', '10 Hub'), { recursive: true });
    await page.setViewportSize({ width: 1280, height: 720 });
  }
});

test('a deep folder path in the board switcher wraps after a slash and never cuts a word', async ({ page }) => {
  await relinkVault();
  const deep = '30 Archive/2026 Planning Notes/Household Projects Long Folder/Kitchen Renovation Schedule/Deep Board.md';
  fs.mkdirSync(path.join(dir, 'vault', path.dirname(deep)), { recursive: true });
  fs.writeFileSync(path.join(dir, 'vault', deep), ['---', 'title: Deep Board with a much longer title than the switcher width allows', 'kanban-plugin: basic', '---', '', '## Next', '', '- [ ] One', '', ''].join('\n'));
  await expect.poll(async () => (await (await fetch(`${base}/api/boards`)).json()).boards?.some((b) => /Deep Board/.test(b.title)), { timeout: 15_000 }).toBe(true);
  try {
    for (const width of [1600, 768]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
      await page.getByRole('button', { name: 'Switch board' }).click();
      const row = page.getByRole('menuitemradio', { name: /Deep Board/ });
      await expect(row).toContainText(path.posix.dirname(deep));
      const r = await row.evaluate((el) => {
        const spans = [...el.querySelectorAll('span.block')];
        const rowBox = el.getBoundingClientRect();
        let split = 0, outside = 0, lines = 0;
        for (const span of spans) {
          const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
          const tops = new Set();
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            for (const m of n.data.matchAll(/[^\s/]+/g)) {
              const range = document.createRange();
              range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
              const rects = [...range.getClientRects()].filter((x) => x.width > 0);
              if (rects.length !== 1) split++;
              for (const x of rects) { tops.add(Math.round(x.top)); if (x.right > rowBox.right + 0.5 || x.left < rowBox.left - 0.5) outside++; }
            }
          }
          lines += tops.size;
        }
        return { split, outside, lines, overflow: spans.some((s) => s.scrollWidth > s.clientWidth) };
      });
      expect(r).toMatchObject({ split: 0, outside: 0, overflow: false });
      expect(r.lines).toBeGreaterThan(2);
      await page.keyboard.press('Escape');
    }
  } finally {
    fs.rmSync(path.join(dir, 'vault', '30 Archive'), { recursive: true });
    await page.setViewportSize({ width: 1280, height: 720 });
  }
});

test('toast Undo waits while a card is grabbed, then Ctrl+Z restores and focuses the card', async ({ page }) => {
  const file = 'Canopy/Boards/Grab Undo.md';
  const abs = path.join(dir, 'vault', file);
  fs.writeFileSync(abs, ['---', 'title: Grab Undo', 'kanban-plugin: basic', '---', '', '## Todo', '', '- [ ] Alpha', '- [ ] Bravo', '- [ ] Charlie', '', ''].join('\n'));
  try {
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(file)}`);
    await page.getByRole('listitem').filter({ hasText: 'Bravo' }).focus();
    await page.keyboard.press('Delete');
    await expect.poll(() => fs.readFileSync(abs, 'utf8').includes('Bravo')).toBe(false);
    const charlie = page.getByRole('listitem').filter({ hasText: 'Charlie' });
    await expect(charlie).toBeFocused();
    await page.keyboard.press('Space');
    const undo = page.locator('.bd-notice').getByRole('button', { name: 'Undo' });
    await expect(undo).toHaveAttribute('aria-disabled', 'true');
    await undo.click({ force: true });
    await page.waitForTimeout(300);
    await expect(page.getByRole('listitem').filter({ hasText: 'Bravo' })).toHaveCount(0);
    await charlie.focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('.bd-live')).toHaveText('Move cancelled.');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(page.getByRole('listitem').filter({ hasText: 'Bravo' })).toBeFocused();
    await expect.poll(() => /Alpha[\s\S]*Bravo[\s\S]*Charlie/.test(fs.readFileSync(abs, 'utf8'))).toBe(true);
  } finally {
    fs.rmSync(abs, { force: true });
  }
});

test('a focused card keeps focus when Obsidian inserts above it, moves it or edits it, and focus goes to its neighbor when Obsidian deletes it', async ({ page }) => {
  const notes = 'Canopy/Boards/Reload Board.md';
  const abs = path.join(dir, 'vault', notes);
  const write = (next, done) => writeAtomic(abs, ['---', 'kanban-plugin: basic', '---', '', '## Next', '', ...next.map((c) => `- [ ] ${c}`), '', '## Later', '', ...done.map((c) => `- [ ] ${c}`), '', ''].join('\n'));
  write(['One', 'Two', 'Three'], ['Shipped']);
  try {
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(notes)}`);
    const card = (t) => page.locator('[data-card-id]').filter({ hasText: new RegExp(`^${t}$`) });
    await card('Two').focus();
    write(['Zero', 'One', 'Two', 'Three'], ['Shipped']);
    await expect(card('Zero')).toBeVisible({ timeout: 12000 });
    // The node that holds focus still shows Two; a positional id would hand it to One.
    await expect(card('Two')).toBeFocused();
    write(['Zero', 'One', 'Three'], ['Two', 'Shipped']);
    await expect(page.getByRole('list', { name: 'Later' }).locator('[data-card-id]').filter({ hasText: 'Two' })).toBeFocused({ timeout: 12000 });
    write(['Zero', 'One', 'Three'], ['Two edited', 'Shipped']);
    await expect(card('Two edited')).toBeFocused({ timeout: 12000 });
    write(['Zero', 'One', 'Three'], ['Shipped']);
    await expect(card('Two edited')).toHaveCount(0, { timeout: 12000 });
    await expect(card('Shipped')).toBeFocused();
  } finally {
    fs.rmSync(abs, { force: true });
  }
});

test('Delete sits in the card menu, so one hover button keeps a short title on one line', async ({ page }) => {
  const notes = 'Canopy/Boards/Menu Delete Board.md';
  const abs = path.join(dir, 'vault', notes);
  fs.writeFileSync(abs, ['---', 'kanban-plugin: basic', '---', '', '## Next', '', '- [ ] Alpha', '- [ ] Bravo', '', ''].join('\n'));
  try {
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(notes)}`);
    const alpha = page.locator('[data-card-id]').filter({ hasText: 'Alpha' });
    await alpha.hover();
    await expect(alpha.getByRole('button')).toHaveCount(2); // Mark done and Card actions
    // The title gives up no more than the menu's 32 px hit area takes from its first line.
    const reserve = await alpha.evaluate((c) => {
      const t = c.querySelector('.bd-card-title').getBoundingClientRect();
      const m = c.querySelector('.bd-card-more'); const r = m.getBoundingClientRect(); const a = getComputedStyle(m, '::after');
      return { gap: c.querySelector('.bd-card-gap').getBoundingClientRect().width, need: t.right - (r.left + parseFloat(a.left)) };
    });
    expect(reserve.gap).toBeGreaterThanOrEqual(reserve.need);
    expect(reserve.gap).toBeLessThanOrEqual(reserve.need + 2);
    await deleteByMenu(page, 'Alpha');
    await expect.poll(() => fs.readFileSync(abs, 'utf8')).not.toContain('Alpha');
    await expect(page.locator('[data-card-id]').filter({ hasText: 'Bravo' })).toBeFocused();
  } finally {
    fs.rmSync(abs, { force: true });
  }
});

test('focus on a list control or card stays at its place when Obsidian renames the list with no cards in common or deletes it', async ({ page }) => {
  const notes = 'Canopy/Boards/List Focus Board.md';
  const abs = path.join(dir, 'vault', notes);
  const write = (lists) => writeAtomic(abs, ['---', 'kanban-plugin: basic', '---', '',
    ...lists.flatMap(([t, cards]) => [`## ${t}`, '', ...cards.map((c) => `- [ ] ${c}`), '', '']), ''].join('\n'));
  write([['Next', ['One', 'Two']], ['Later', ['Shipped']]]);
  try {
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(notes)}`);
    const col = (t) => page.locator('.bd-col').filter({ has: page.getByRole('list', { name: t, exact: true }) });
    const title = (t) => col(t).locator('.bd-col-title');
    await title('Next').focus();
    // Renamed in Obsidian with every card replaced, so the list gets a new id and a new node.
    write([['Soon', ['Uno', 'Dos']], ['Later', ['Shipped']]]);
    await expect(title('Soon')).toBeVisible({ timeout: 12000 });
    await expect(title('Soon')).toBeFocused();
    const card = (t) => page.locator('[data-card-id]').filter({ hasText: new RegExp(`^${t}$`) });
    await card('Dos').focus();
    write([['Today', ['Ein', 'Zwei']], ['Later', ['Shipped']]]);
    await expect(card('Zwei')).toBeVisible({ timeout: 12000 });
    await expect(card('Zwei')).toBeFocused();
    await col('Later').getByRole('button', { name: 'From chat' }).focus();
    write([['Today', ['Ein', 'Zwei']]]);
    await expect(col('Later')).toHaveCount(0, { timeout: 12000 });
    await expect(col('Today').getByRole('button', { name: 'From chat' })).toBeFocused();
    // A list menu open during the reload: focus goes to the menu button of the list now at that place.
    await col('Today').getByRole('button', { name: 'List actions for Today' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeFocused();
    write([['Monday', ['Un', 'Deux', 'Trois']]]);
    await expect(col('Monday')).toBeVisible({ timeout: 12000 });
    await expect(col('Monday').getByRole('button', { name: 'List actions for Monday' })).toBeFocused();
    // The focused card and the one above it go: focus lands on the last card left above it.
    await card('Trois').focus();
    write([['Monday', ['Un']]]);
    await expect(card('Trois')).toHaveCount(0, { timeout: 12000 });
    await expect(card('Un')).toBeFocused();
  } finally {
    fs.rmSync(abs, { force: true });
  }
});

test('Mark done keeps one name, reports its state with aria-pressed and is announced both ways', async ({ page }) => {
  const notes = 'Canopy/Boards/Done Toggle Board.md';
  const abs = path.join(dir, 'vault', notes);
  fs.writeFileSync(abs, ['---', 'kanban-plugin: basic', '---', '', '## Next', '', '- [ ] Alpha', '', ''].join('\n'));
  try {
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(notes)}`);
    const check = page.getByRole('button', { name: 'Mark Alpha done' });
    await check.focus();
    await page.keyboard.press('Space');
    await expect(check).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.bd-live')).toHaveText('Marked Alpha done.');
    await expect.poll(() => fs.readFileSync(abs, 'utf8')).toContain('- [x] Alpha');
    await page.keyboard.press('Space');
    await expect(check).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.bd-live')).toHaveText('Marked Alpha not done.');
  } finally {
    fs.rmSync(abs, { force: true });
  }
});

test('an open card menu closes when the lists scroll under it, so it never floats away from its card', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  const notes = 'Canopy/Boards/Scroll Menu Board.md';
  const abs = path.join(dir, 'vault', notes);
  fs.writeFileSync(abs, ['---', 'kanban-plugin: basic', '---', '', ...['One', 'Two', 'Three', 'Four'].flatMap((t) => [`## ${t}`, '', `- [ ] Card ${t}`, '', '']), ''].join('\n'));
  try {
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(notes)}`);
    await page.getByRole('button', { name: 'Card actions for Card One' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await page.locator('.bd-columns').evaluate((el) => { el.scrollLeft = 200; });
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Card actions for Card One' })).toBeFocused();
  } finally {
    fs.rmSync(abs, { force: true });
  }
});

test('the board title, board picker and first list share one left edge, and the header actions and toolbar row share one right edge', async ({ page }) => {
  for (const width of [1600, 1024, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
    await expect(page.getByRole('heading', { name: 'E2E Board' })).toBeVisible();
    await expect(page.locator('.bd-search')).toBeVisible();
    const m = await page.evaluate(() => {
      const left = (sel) => document.querySelector(sel).getBoundingClientRect().left;
      const right = (sel) => document.querySelector(sel).getBoundingClientRect().right;
      const range = document.createRange();
      range.selectNodeContents(document.querySelector('.bd-page h1'));
      return { title: range.getBoundingClientRect().left, search: left('.tb-row > :first-child'), list: left('.bd-col'), head: right('.bd-page .nk-page-header-row'), filters: right('.tb-row') };
    });
    expect(Math.abs(m.title - m.search), `${width}: title ${m.title} vs picker ${m.search}`).toBeLessThanOrEqual(1);
    expect(Math.abs(m.search - m.list), `${width}: picker vs first list`).toBeLessThanOrEqual(1);
    expect(Math.abs(m.head - m.filters), `${width}: header right vs filter row right`).toBeLessThanOrEqual(1);
  }
});

test('a date token that is not a real day shows a Not a date chip and drawer warning, a picked date replaces it, and card names carry the due date', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-02T12:00:00'));
  const before = fileText();
  writeAtomic(path.join(dir, 'vault', BOARD), before.replace('## Backlog\r\n\r\n', '## Backlog\r\n\r\n- [ ] Renew passport @{2026-13-01}\r\n'));
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await expect(page.getByRole('listitem').filter({ hasText: 'Tagged card' })).toHaveAttribute('aria-label', /^Tagged card, (done, )?due Jan 15, 2030\. /);
  const card = page.getByRole('listitem').filter({ hasText: 'Renew passport' });
  await expect(card.locator('.bd-card-title')).toHaveText('Renew passport');
  await expect(card.locator('.bd-due')).toHaveText('Not a date');
  await expect(card).toHaveAttribute('aria-label', /^Renew passport, due date 2026-13-01 is not a real day\. /);
  await expect(card).not.toContainText('undefined');
  await card.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: /Card details/ });
  const due = dialog.getByRole('button', { name: /^Due date/ });
  await expect(due).toHaveAccessibleName('Due date: No date');
  await expect(dialog.locator('.bd-detail-warn')).toHaveText('The card says @{2026-13-01}, which is not a real day. Pick a date to replace it.');
  await due.click();
  // The month grid takes focus, and Shift+Tab from its first control wraps inside it, not back into the sheet.
  await expect(page.getByRole('button', { name: 'Mon Nov 02 2026' })).toBeFocused();
  await page.getByRole('button', { name: 'Previous month' }).focus();
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.df-pop'))).toBe(true);
  await page.getByRole('button', { name: 'Next month' }).click();
  await page.getByRole('button', { name: 'Tue Dec 01 2026' }).click();
  await expect.poll(() => fileText().includes('- [ ] Renew passport @{2026-12-01}\r\n')).toBe(true);
  expect(fileText()).not.toContain('2026-13-01');
  await expect(dialog.locator('.bd-detail-warn')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(card.locator('.bd-due')).toHaveText('Dec 1');
  writeAtomic(path.join(dir, 'vault', BOARD), before);
});

test('a card with a real due date and a bad date token shows both chips, names both, and a picked date drops the bad token', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-02T12:00:00'));
  const before = fileText();
  writeAtomic(path.join(dir, 'vault', BOARD), before.replace('## Backlog\r\n\r\n', '## Backlog\r\n\r\n- [ ] Pay bill @{2026-11-05} @{2026-02-30}\r\n'));
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  const card = page.getByRole('listitem').filter({ hasText: 'Pay bill' });
  await expect(card.locator('.bd-card-title')).toHaveText('Pay bill');
  await expect(card.locator('.bd-due')).toHaveText(['Nov 5', 'Not a date']);
  await expect(card).toHaveAttribute('aria-label', /^Pay bill, due Nov 5, due date 2026-02-30 is not a real day\. /);
  await card.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: /Card details/ });
  const due = dialog.getByRole('button', { name: /^Due date/ });
  await expect(due).toHaveAccessibleName('Due date: Thu Nov 05 2026');
  await expect(dialog.locator('.bd-detail-warn')).toHaveText('The card also says @{2026-02-30}, which is not a real day, so the board ignores it.');
  await dialog.getByRole('button', { name: 'Remove bad date' }).click();
  await expect.poll(() => fileText().includes('- [ ] Pay bill @{2026-11-05}\r\n')).toBe(true);
  await expect(dialog.locator('.bd-detail-warn')).toHaveCount(0);
  await expect(due).toBeFocused();
  await expect(due).toHaveAccessibleName('Due date: Thu Nov 05 2026');
  await page.keyboard.press('Escape');
  await expect(card.locator('.bd-due')).toHaveText(['Nov 5']);
  writeAtomic(path.join(dir, 'vault', BOARD), before);
});

test('at Josh\'s 1712 px window the board reads at a glance: 14 px titles, nothing under 12 px or faded on the board, drawer, menu or toast, and menus are solid', async ({ page }) => {
  const legible = 'Canopy/Boards/Legible Board.md';
  const abs = path.join(dir, 'vault', legible);
  fs.writeFileSync(abs, ['---', 'kanban-plugin: basic', '---', '', '## Next', '', '- [ ] Alpha #docs @{2030-01-15}', '- [ ] Bravo', '', '', '## Done', '', '**Complete**', '- [x] Shipped', '', ''].join('\n'));
  // Every visible text node and ::before label under the given roots, with its size and the product of its ancestors' opacity.
  const scan = (sel) => page.evaluate((s) => {
    const out = [];
    const fade = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o; };
    for (const root of document.querySelectorAll(s)) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n; (n = w.nextNode());) {
        const el = n.parentElement; if (!n.textContent.trim() || !el.getClientRects().length) continue;
        out.push({ t: n.textContent.trim(), size: parseFloat(getComputedStyle(el).fontSize), o: fade(el) });
      }
      for (const el of root.querySelectorAll('input, textarea, select, *')) {
        const b = getComputedStyle(el, '::before');
        if (b.content && b.content !== 'none' && b.content !== '""' && el.getClientRects().length) out.push({ t: `${el.className}::before`, size: parseFloat(b.fontSize), o: fade(el) * +b.opacity });
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && el.getClientRects().length) out.push({ t: `${el.tagName} field`, size: parseFloat(getComputedStyle(el).fontSize), o: fade(el) });
      }
    }
    return out;
  }, sel);
  const legibleText = (items) => {
    expect(items.filter((x) => x.size < 12)).toEqual([]);
    expect(items.filter((x) => x.o < 0.99)).toEqual([]);
  };
  try {
    await page.setViewportSize({ width: 1712, height: 1000 });
    await page.emulateMedia({ colorScheme: 'dark' });
    // The first board fetch is the slow step under a loaded suite: wait for its response, then for the card.
    const loaded = page.waitForResponse((r) => r.url().includes('/api/boards/file') && r.request().method() === 'GET', { timeout: 30_000 });
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(legible)}`);
    await loaded;
    const alpha = page.locator('[data-card-id]').filter({ hasText: 'Alpha' });
    await expect(page.locator('[data-card-id]').filter({ hasText: 'Shipped' })).toBeVisible({ timeout: 15_000 });
    const board = await scan('.bd-page');
    legibleText(board);
    for (const t of ['Alpha', 'Shipped', 'Next', 'Done']) expect(board.find((x) => x.t === t).size).toBeGreaterThanOrEqual(14);
    for (const t of ['docs', 'Jan 15, 2030']) expect(board.find((x) => x.t === t).size).toBeGreaterThanOrEqual(12.5);

    await alpha.click();
    const dialog = page.getByRole('dialog', { name: /Card details/ });
    await expect(dialog).toBeVisible();
    await expect.poll(async () => (await scan('[role="dialog"]')).every((x) => x.o >= 0.99)).toBe(true);
    const drawer = await scan('[role="dialog"]');
    legibleText(drawer);
    // Title, description, list and due date fields at 14 px; only the tag chip's own input stays chip-sized.
    expect(drawer.filter((x) => / field$/.test(x.t) && x.size >= 14).length).toBeGreaterThanOrEqual(4);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    await alpha.hover();
    await page.getByRole('button', { name: /^Card actions for Alpha/ }).click();
    const menu = page.getByRole('menu');
    await expect.poll(() => menu.evaluate((m) => { let o = 1; for (let e = m; e; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o; })).toBeGreaterThanOrEqual(0.99);
    // Frosted glass (DESIGN.md): a dense fill plus blur, so card text never shows through.
    const glass = await menu.evaluate((m) => { const s = getComputedStyle(m); const a = s.backgroundColor.match(/\/\s*([\d.]+)\)|rgba\([^)]*,\s*([\d.]+)\)/); return { alpha: a ? +(a[1] ?? a[2]) : 1, blur: /blur/.test(s.backdropFilter || s.webkitBackdropFilter || '') }; });
    expect(glass.alpha).toBeGreaterThanOrEqual(0.9);
    expect(glass.alpha === 1 || glass.blur).toBe(true);
    legibleText(await scan('[role="menu"]'));
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    const toast = page.locator('.bd-notice');
    await expect(toast).toContainText('Archived');
    await expect.poll(async () => (await scan('.bd-notice')).every((x) => x.o >= 0.99)).toBe(true);
    legibleText(await scan('.bd-notice'));
  } finally {
    fs.rmSync(abs, { force: true });
  }
});

test('editing a field in card detail saves the field line and keeps unknown lines and the settings block', async ({ page }) => {
  const file = 'Canopy/Boards/Field Lines.md';
  const abs = path.join(dir, 'vault', file);
  const settings = '{"kanban-plugin":"board","canopy":{"people":[{"name":"Ada Park","color":"blue"},{"name":"Ravi Okafor","color":"teal"}]},"zzz-extra":1}';
  fs.writeFileSync(abs, [
    '---', 'kanban-plugin: basic', '---', '', '## Next', '',
    '- [ ] Alpha card @{2030-03-01}', '    owner:: Ada Park', '    mood:: cheerful', '    Free note kept as is', '',
    '- [ ] Bravo card', '',
    '%% kanban:settings', '```', settings, '```', '%%', '',
  ].join('\n'));
  try {
    await page.goto(`${base}/?view=board&board=${encodeURIComponent(file)}`);
    await page.locator('[data-card-id]').filter({ hasText: 'Alpha card' }).click();
    const dialog = page.getByRole('dialog', { name: /Card details/ });
    await dialog.getByRole('button', { name: /^Owner: / }).click();
    await page.getByRole('menuitemradio', { name: 'Ravi Okafor' }).click();
    await expect.poll(() => /owner:: Ravi Okafor/.test(fs.readFileSync(abs, 'utf8'))).toBe(true);
    const saved = fs.readFileSync(abs, 'utf8');
    expect(saved).not.toContain('owner:: Ada Park');
    expect(saved).toContain('mood:: cheerful');
    expect(saved).toContain('Free note kept as is');
    expect(saved).toContain('@{2030-03-01}');
    expect(saved).toContain('"zzz-extra":1');
    expect(saved).toContain('Bravo card');
  } finally {
    fs.rmSync(abs, { force: true });
  }
});

test('right-clicking a card opens its card actions, not the app menu', async ({ page }) => {
  fs.writeFileSync(path.join(vaultDir(), BOARD), boardText);
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await page.getByRole('listitem').filter({ hasText: 'First card' }).locator('.bd-card-title').click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Card actions for First card' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Archive' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
  await expect(page.getByRole('menu', { name: 'Context menu' })).toHaveCount(0);
});

test('Add list asks for a name, Escape cancels, Enter creates the list and scrolls it into view', async ({ page }) => {
  const before = fileText();
  await page.setViewportSize({ width: 760, height: 900 });
  await page.goto(`${base}/?view=board&board=${encodeURIComponent(BOARD)}`);
  await page.locator('.bd-col-new').click();
  const name = page.getByLabel('New list name');
  await expect(name).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(name).toHaveCount(0);
  expect(fileText()).toBe(before);
  await page.locator('.bd-col-new').click();
  await name.fill('Parked');
  await page.keyboard.press('Enter');
  await expect.poll(() => fileText().includes('## Parked')).toBe(true);
  expect(fileText()).not.toContain('List 3');
  await expect(page.getByRole('region', { name: /^Parked,/ })).toBeInViewport();
  writeAtomic(path.join(dir, 'vault', BOARD), before);
});
