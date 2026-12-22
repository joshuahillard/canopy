// Quality-of-life lane end-to-end tests: search and jump, marks, slash prompts, keys, files, find, export, notifications.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/qol.spec.mjs
// Each run seeds a scratch events folder under the OS temp dir and serves the built app on a free port.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
// Other lanes build and test on this PC at night; give each check room on a busy machine.
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import AxeBuilder from '../web/node_modules/@axe-core/playwright/dist/index.mjs';

const HOST = 'TEST-PC';
const A = `${HOST}:qol-a`;
const B = `${HOST}:qol-b`;
// A chat in an old day file: search finds it, but the live state replays only today and yesterday.
const OLD = `${HOST}:qol-old`;
const OLD_REPLY_TS = '2026-01-05T10:00:05.000Z';
const OLD2 = `${HOST}:qol-old2`;
let dir, server, base;
test.describe.configure({ mode: 'serial', retries: 1 });
// At 1280 px the shell is wider than the window (see the lane log), so these checks run at a desktop width.
test.use({ viewport: { width: 1600, height: 900 }, screenshot: 'only-on-failure' });

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-qol-'));
  const old = { host: HOST, session_id: 'qol-old', cwd: 'C:/work/archive' };
  fs.mkdirSync(path.join(dir, 'events'));
  fs.writeFileSync(path.join(dir, 'events', '2026-01-05.jsonl'), [
    { ...old, event: 'UserPromptSubmit', ts: '2026-01-05T10:00:00.000Z', prompt: 'Summarize the quarterly archive' },
    { ...old, event: 'AssistantText', ts: OLD_REPLY_TS, text: 'The quarterly archive holds three boxes of receipts.' },
    { ...old, event: 'Stop', ts: '2026-01-05T10:00:06.000Z', last_assistant_message: 'The quarterly archive holds three boxes of receipts.' },
    { ...old, session_id: 'qol-old2', event: 'UserPromptSubmit', ts: '2026-01-05T11:00:00.000Z', prompt: 'Count the spare office keys' },
    { ...old, session_id: 'qol-old2', event: 'Stop', ts: '2026-01-05T11:00:04.000Z', last_assistant_message: 'There are four spare keys.' },
    // 70 turns, more than the 60 a chat shows at first; only the first turn says zebra.
    ...Array.from({ length: 70 }, (_, i) => {
      const ts = (s) => new Date(Date.UTC(2026, 0, 5, 12, i, s)).toISOString();
      const long = { ...old, session_id: 'qol-long' };
      return [{ ...long, event: 'UserPromptSubmit', ts: ts(0), prompt: i === 0 ? 'Feed the zebra' : `Step ${i}` },
        { ...long, event: 'Stop', ts: ts(1), last_assistant_message: `Done ${i}` }];
    }).flat(),
  ].map((e) => `${JSON.stringify(e)}\n`).join(''));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const a = { session_id: 'qol-a', cwd: 'C:/work/demo' };
  await hook('UserPromptSubmit', { ...a, prompt: 'Plan the release checklist' });
  await wait(5);
  await hook('AssistantText', { ...a, text: 'The obsidian link opens the vault note for each release.' });
  await hook('PreToolUse', { ...a, tool_name: 'Edit', tool_use_id: 'e1', tool_input: { file_path: 'C:/work/demo/src/app.ts', old_string: 'one\ntwo', new_string: 'one\nthree' } });
  await hook('PostToolUse', { ...a, tool_name: 'Edit', tool_use_id: 'e1', tool_input: { file_path: 'C:/work/demo/src/app.ts', old_string: 'one\ntwo', new_string: 'one\nthree' }, tool_response: { type: 'update' } });
  await wait(5);
  await hook('AssistantText', { ...a, text: 'Release checklist done. The release notes are in the vault.' });
  await hook('Stop', { ...a, last_assistant_message: 'Release checklist done. The release notes are in the vault.' });
  await wait(5);
  await hook('UserPromptSubmit', { session_id: 'qol-b', cwd: 'C:/work/other', prompt: 'Fix the flaky login test' });
  await wait(5);
  await hook('Stop', { session_id: 'qol-b', last_assistant_message: 'Fixed the login test.' });
  await server.flush();
});

test.afterAll(async () => {
  server.closeClients();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

// Files moved into the header's overflow menu.
const openFiles = async (page) => {
  await page.getByRole('button', { name: 'More chat actions' }).click();
  await page.getByRole('menuitem', { name: 'Files', exact: true }).click();
};

const openChat = async (page, key) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(key)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
};

// These chats come in through hooks, as terminal chats do, so Recents shows them only with the Everywhere filter.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('canopy.chatFilter', JSON.stringify({ everywhere: true }))));

test('palette finds words inside messages and jumps to the reply', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await expect(page.locator(`[data-chat="${A}"]`)).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('obsidian link');
  const hit = page.locator('[id^=palette-opt-]').filter({ has: page.locator('mark') }).first();
  await expect(hit).toContainText('obsidian');
  await hit.click();
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(A)));
  await expect(page.locator('.aw-jump-flash')).toHaveCount(1);
  expect(await page.evaluate(() => CSS.highlights?.get('canopy-search')?.size ?? 0)).toBeGreaterThan(0);
});

test('a search hit and a message link open a chat older than the live two days', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await expect(page.locator(`[data-chat="${A}"]`)).toBeVisible();
  await expect(page.locator(`[data-chat="${OLD}"]`)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('quarterly archive');
  const hit = page.locator('[id^=palette-opt-]').filter({ hasText: 'three boxes' }).first();
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(OLD)));
  await expect(page.locator('.aw-jump-flash')).toHaveCount(1);
  await expect(page.getByText('Chat not found.')).toHaveCount(0);
  await page.goto(`${base}/?chat=${encodeURIComponent(OLD)}&at=${encodeURIComponent(OLD_REPLY_TS)}`);
  await expect(page.locator('.aw-jump-flash')).toHaveCount(1);
  await expect(page.getByText('three boxes of receipts').first()).toBeVisible();
  await expect(page.getByText('Chat not found.')).toHaveCount(0);
});

test('an older chat lookup never pulls you away from where you went next', async ({ page }) => {
  // Slow every older-chat lookup so the user moves on before it answers.
  await page.route(/\/api\/events\?.*session_id=(qol-gone|qol-old(?!2))/, async (route) => { await wait(1500); await route.continue(); });
  await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:qol-gone`)}`);
  await page.locator(`[data-chat="${A}"]`).click();
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(A)));
  await wait(2000);
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(A)));
  await expect(page.getByText('Chat not found.')).toHaveCount(0);
  // Two older chats picked in a row: the second one opens, not the slower first.
  await page.evaluate(([a, b]) => {
    window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: a }));
    window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: b }));
  }, [OLD, OLD2]);
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(OLD2)));
  await expect(page.getByText('There are four spare keys.').first()).toBeVisible();
  await wait(2000);
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(OLD2)));
});

test('star, pin and tag a chat, then see it under Starred chats and with its tag', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  const tile = page.locator(`[data-chat="${B}"]`);
  await tile.hover();
  await page.locator(`[data-more="${B}"]`).click();
  await page.getByRole('menuitem', { name: 'Star' }).click();
  await tile.hover();
  await page.locator(`[data-more="${B}"]`).click();
  await page.getByRole('menuitem', { name: 'Pin to top' }).click();
  await expect(page.locator('[data-chat]').first()).toHaveAttribute('data-chat', B);
  // The tile leaves its old place with an exit animation; wait until only the pinned copy remains.
  await expect(tile).toHaveCount(1);
  await tile.hover();
  await page.locator(`[data-more="${B}"]`).click();
  await page.getByRole('menuitem', { name: 'Add tags' }).click();
  await page.getByLabel('Tag name').fill('flaky');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Tags' }).getByRole('button', { name: 'flaky', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.goto(`${base}/?view=settings&section=archive`);
  const starred = page.locator('.pv-row').filter({ has: page.getByRole('button', { name: 'Unstar' }) });
  await expect(starred).toHaveCount(1);
  await expect(starred).toContainText(/login/i);
  await page.goto(`${base}/?view=home`);
  // Tags are metadata: they ride in the row's tooltip, not its text.
  await expect(page.locator(`[data-chat="${B}"]`)).toHaveAttribute('title', /#flaky/);
  await expect(page.locator(`[data-chat="${B}"]`)).not.toContainText('#flaky');
});

test('slash inserts a saved prompt in the New chat box', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: {} })));
  const box = page.getByLabel('First prompt');
  await box.click();
  await page.keyboard.type('/rev');
  const menu = page.getByRole('listbox', { name: 'Saved prompts' });
  await expect(menu).toBeVisible();
  // Escape closes the menu and leaves the New chat page open.
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(box).toBeVisible();
  await box.fill('');
  await page.keyboard.type('/rev');
  await expect(menu).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue(/^Review the changes/);
  await expect(page.getByRole('button', { name: 'Save prompt', exact: true })).toBeVisible();
});

test('? opens the shortcut sheet and j opens a chat', async ({ page }) => {
  await page.goto(`${base}/?view=dashboard`);
  await expect(page.locator('[data-chat]').first()).toBeVisible();
  await page.keyboard.press('Shift+?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  // The sheet and the palette are wider than the shared 560 px dialog so labels fit on one line.
  expect((await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).boundingBox()).width).toBeGreaterThan(760);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+k');
  expect((await page.getByRole('dialog', { name: 'Command palette' }).boundingBox()).width).toBeGreaterThan(700);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toHaveCount(0);
  await page.keyboard.press('j');
  await expect(page).toHaveURL(/chat=/);
});

test('files changed lists the edit as a diff', async ({ page }) => {
  await openChat(page, A);
  await openFiles(page);
  const dialog = page.getByRole('dialog', { name: 'Files changed' });
  await expect(dialog.getByRole('button', { name: /app\.ts/ })).toContainText('+1');
  await expect(dialog.locator('.aw-diff-del')).toContainText('two');
  await expect(dialog.locator('.aw-diff-add')).toContainText('three');
});

test('header Share shows a word, Files lives in More chat actions, and every bulk action shows a word', async ({ page }) => {
  await openChat(page, A);
  await page.getByRole('button', { name: 'More chat actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Files', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Share or export chat' }).locator('.aw-hdr-label')).toHaveText('Share');
  await expect(page.getByRole('button', { name: 'Share or export chat' }).locator('.aw-hdr-label')).toBeVisible();
  await page.locator(`[data-chat="${A}"]`).click({ modifiers: ['ControlOrMeta'] });
  await page.locator(`[data-chat="${B}"]`).click({ modifiers: ['ControlOrMeta'] });
  const bar = page.getByRole('toolbar', { name: '2 chats selected' });
  for (const word of ['Star', 'Pin', 'Tag', 'Mark read', 'Archive']) await expect(bar.getByRole('button', { name: word, exact: true })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Clear selection', exact: true })).toHaveText('Clear');
  // Star turns into Unstar on the same button, so keyboard focus stays on it.
  await bar.getByRole('button', { name: 'Star', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(bar.getByRole('button', { name: 'Unstar', exact: true })).toBeFocused();
});

test('Ctrl+F finds words across the chat', async ({ page }) => {
  await openChat(page, A);
  await page.locator('main').click({ position: { x: 40, y: 200 } });
  // Type at once: letters typed right after Ctrl+F must land in the box, not the page or the composer.
  await page.keyboard.press('ControlOrMeta+f');
  await page.keyboard.type('release');
  const find = page.getByRole('search', { name: 'Find in this chat' });
  await expect(find.getByRole('textbox')).toHaveValue('release');
  await expect(find.getByRole('textbox')).toBeFocused();
  await expect(find.getByRole('status')).toHaveText(/^1 of \d+$/);
  await expect(find.getByRole('button', { name: 'Next match (Enter)' })).toBeVisible();
  // Reopened, the palette starts empty even when typed into at once.
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('alpha');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('beta');
  await expect(page.getByRole('combobox', { name: 'Command palette' }).or(page.getByRole('textbox', { name: 'Command palette' }))).toHaveValue('beta');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+f');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('search', { name: 'Find in this chat' })).toHaveCount(0);
});

test('find right after Ctrl+F also searches the turns a long chat shows only once find opens', async ({ page }) => {
  await openChat(page, `${HOST}:qol-long`);
  await expect(page.getByText('Done 69', { exact: true })).toBeVisible();
  await page.locator('main').click({ position: { x: 40, y: 200 } });
  await page.keyboard.press('ControlOrMeta+f');
  await page.keyboard.type('zebra');
  await expect(page.getByRole('search', { name: 'Find in this chat' }).getByRole('status')).toHaveText('1 of 1');
});

test('copy summary for a teammate puts the ask and the latest reply on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await openChat(page, A);
  await page.getByRole('button', { name: 'Share or export chat' }).click();
  await page.getByRole('menuitem', { name: 'Copy summary for a teammate' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Summary copied' })).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Asked: Plan the release checklist');
  expect(text).toContain('Files changed: `app.ts`');
});

test('a chat that starts waiting raises one desktop notification', async ({ browser }) => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    localStorage.setItem('canopy.notify', JSON.stringify({ desktop: true, onlyHidden: false }));
    localStorage.setItem('canopy.chatFilter', JSON.stringify({ everywhere: true }));
    window.__notes = [];
    window.Notification = class { static permission = 'granted'; static requestPermission = async () => 'granted'; constructor(t, o) { window.__notes.push([t, o?.body]); } close() {} };
  });
  const page = await context.newPage();
  await page.goto(`${base}/?view=home`);
  await expect(page.locator(`[data-chat="${B}"]`)).toBeVisible();
  await hook('Notification', { session_id: 'qol-b', cwd: 'C:/work/other', message: 'Claude needs your permission to use Bash' });
  await expect.poll(() => page.evaluate(() => window.__notes.length)).toBe(1);
  expect((await page.evaluate(() => window.__notes))[0][0]).toMatch(/^Waiting on you: /);
  await context.close();
});

test('palette hits, files dialog and shortcut sheet pass axe (WCAG 2.1 AA)', async ({ page }) => {
  const check = async (selector) => {
    // Rows fade in; scan once the motion has settled so contrast is measured at full opacity.
    await page.waitForTimeout(600);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).include(selector).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0].target.join(' ')}`)).toEqual([]);
  };
  await page.goto(`${base}/?view=home`);
  await expect(page.locator(`[data-chat="${A}"]`)).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('obsidian link');
  await expect(page.locator('mark').first()).toBeVisible();
  await check('[role=dialog]');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toHaveCount(0);
  await page.keyboard.press('Shift+?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await check('[role=dialog]');
  await page.keyboard.press('Escape');
  await openChat(page, A);
  await openFiles(page);
  await expect(page.getByRole('dialog', { name: 'Files changed' }).locator('.aw-diff')).toBeVisible();
  await check('[role=dialog]');
});

// The tests below post live events, so they run last and leave the earlier tests' chat order alone.
test('an older chat picked while live events arrive, or while a missed link answers, still opens', async ({ page }) => {
  await page.route(/\/api\/events\?.*session_id=qol-gone/, async (route) => { await wait(800); await route.continue(); });
  await page.route(/\/api\/events\?.*session_id=qol-old(?!2)/, async (route) => { await wait(1800); await route.continue(); });
  // A missed ?chat= link answers first; the older chat picked after it still opens.
  await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:qol-gone`)}`);
  await expect(page.locator(`[data-chat="${A}"]`)).toBeVisible();
  await page.evaluate((k) => window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: k })), OLD);
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(OLD)));
  await expect(page.getByText('three boxes of receipts').first()).toBeVisible();
  await expect(page.getByText('Chat not found.')).toHaveCount(0);
  // From an open chat, live events during the lookup do not cancel the pick.
  await openChat(page, A);
  await page.evaluate((k) => window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: k })), OLD);
  await wait(300);
  await hook('Notification', { session_id: 'qol-b', cwd: 'C:/work/other', message: 'still here' });
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(OLD)));
  await expect(page.getByText('three boxes of receipts').first()).toBeVisible();
  // Picked, left for another chat, picked again before the first lookup answers: the second pick opens it.
  await page.goto(`${base}/?view=home`);
  await expect(page.locator(`[data-chat="${A}"]`)).toBeVisible();
  const pickOld = () => page.evaluate((k) => window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: k })), OLD);
  await pickOld();
  await page.locator(`[data-chat="${A}"]`).click();
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(A)));
  await pickOld();
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(OLD)));
  await expect(page.getByText('three boxes of receipts').first()).toBeVisible();
});

test('an older chat the server cannot read offers Try again; deleted chats never show as message hits', async ({ page }) => {
  let fail = true;
  await page.route(/\/api\/events\?.*session_id=qol-old2/, (route) => (fail ? route.fulfill({ status: 500, body: 'down' }) : route.continue()));
  await page.goto(`${base}/?view=home`);
  await expect(page.locator(`[data-chat="${A}"]`)).toBeVisible();
  await page.evaluate((k) => window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: k })), OLD2);
  await expect(page.getByText('Could not load this chat from the server.')).toBeVisible();
  await expect(page.getByText('Chat not found.')).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(OLD2)));
  await expect(page.getByText('There are four spare keys.').first()).toBeVisible();

  await page.evaluate((k) => { localStorage.setItem('canopy.deleted', JSON.stringify([k])); }, OLD);
  await page.goto(`${base}/?view=home`);
  await expect(page.locator(`[data-chat="${A}"]`)).toBeVisible();
  const searched = page.waitForResponse(/\/api\/search\?/);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('quarterly archive');
  await searched;
  await wait(500);
  await expect(page.locator('[id^=palette-opt-]').filter({ hasText: 'three boxes' })).toHaveCount(0);
});

test('an older chat that resumes keeps its earlier history', async ({ page }) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(OLD)}`);
  await expect(page.getByText('three boxes of receipts').first()).toBeVisible();
  // The live state holds only the new event; the earlier history must stay on the page.
  await hook('UserPromptSubmit', { session_id: 'qol-old', cwd: 'C:/work/archive', prompt: 'Add a fourth box of invoices' });
  await expect(page.getByText('Add a fourth box of invoices').first()).toBeVisible();
  await expect(page.getByText('three boxes of receipts').first()).toBeVisible();
});

test('a user bubble sits at the right edge of the text column', async ({ page }) => {
  await openChat(page, A);
  const bubble = page.locator('[data-message-id][data-mine]').first();
  await expect(bubble).toBeVisible();
  const b = await bubble.boundingBox();
  const col = await bubble.evaluate((el) => { const r = el.parentElement.parentElement.getBoundingClientRect(); return { x: r.x, right: r.right }; });
  expect(Math.abs(b.x + b.width - col.right)).toBeLessThanOrEqual(2);
  expect(b.x).toBeGreaterThan(col.x);
});
