// Core screens end-to-end: home, chat, the Canopy tree and sheet, settings, new chat, navigation, narrow widths, archive.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/canopy.spec.mjs --reporter=line
// Seeds a scratch copy of this PC's real hook events (never the originals) plus two small chats, served on a free port.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const REAL_EVENTS = path.join(os.homedir(), 'AppData/Local/AgentWatch/events');
const BIG = 'MAIN-PC:72ac59e7-78e5-45b8-8d3a-7fd6214c42e1';
const HOST = 'TEST-PC';
const SMALL = `${HOST}:core-a`;
const OTHER = `${HOST}:core-b`;
let dir, server, base, port;
test.describe.configure({ mode: 'serial', retries: 1 });
test.use({ viewport: { width: 1600, height: 900 }, screenshot: 'only-on-failure' });
test.setTimeout(90_000);

const start = async (p = 0) => {
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(p, '127.0.0.1', r));
  port = server.address().port;
  base = `http://127.0.0.1:${port}`;
};
const stop = async () => {
  await server.flush();
  server.closeClients();
  const closed = new Promise((r) => server.close(r));
  server.closeAllConnections();
  await closed;
};
const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-core-'));
  const events = path.join(dir, 'events');
  fs.mkdirSync(events, { recursive: true });
  // Only the 94-worker chat's lines: the full 42 MB copy keeps the test server from answering hooks in time.
  const id = BIG.slice(BIG.indexOf(':') + 1);
  for (const f of fs.readdirSync(REAL_EVENTS).filter((f) => f.endsWith('.jsonl'))) {
    const lines = fs.readFileSync(path.join(REAL_EVENTS, f), 'utf8').split('\n').filter((l) => l.includes(id));
    if (lines.length) fs.writeFileSync(path.join(events, f), lines.join('\n') + '\n');
  }
  await start();
  const a = { session_id: 'core-a', cwd: 'C:/work/core' };
  await hook('UserPromptSubmit', { ...a, prompt: 'Draft the core release notes' });
  await wait(5);
  await hook('Stop', { ...a, last_assistant_message: 'Core release notes drafted.' });
  await wait(5);
  await hook('UserPromptSubmit', { session_id: 'core-b', cwd: 'C:/work/other', prompt: 'Check the nightly build' });
  await wait(5);
  await hook('Stop', { session_id: 'core-b', last_assistant_message: 'Nightly build is green.' });
  await server.flush();
});

test.afterAll(async () => {
  await stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

const noOverflow = async (page, what) => {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(o.sw, `${what}: page is wider than the window`).toBeLessThanOrEqual(o.cw);
};
const openChat = async (page, key) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(key)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
};
/** Shows the Canopy tree for the open chat: docked at desktop width, or the sheet opened from the Canopy button. */
const showTree = async (page) => {
  const tree = page.getByRole('tree', { name: 'Workers' });
  if (!(await tree.isVisible())) {
    const opener = page.getByRole('button', { name: 'Canopy', exact: true });
    if ((await opener.getAttribute('aria-expanded')) !== 'true') await opener.click();
  }
  await expect(tree).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => tree.getByRole('treeitem').count(), { timeout: 20_000 }).toBeGreaterThan(10);
  // Let the branches finish growing in.
  await page.waitForTimeout(1500);
  return tree;
};

test('home at 1600 shows its headline in one main without horizontal overflow', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('main')).toHaveCount(1);
  await noOverflow(page, 'home');
});

test('the 94-worker chat shows its title and messages, and Load earlier adds earlier ones', async ({ page }) => {
  await openChat(page, BIG);
  const h1 = page.getByRole('heading', { level: 1 });
  await expect(h1).not.toHaveText('');
  const log = page.getByRole('log', { name: 'Conversation' });
  await expect(log).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 });
  await expect(log).not.toContainText('No messages yet.');
  const more = log.getByRole('button', { name: 'Load earlier' });
  if (await more.isVisible()) {
    const count = () => log.evaluate((el) => el.textContent.length);
    const before = await count();
    await more.click();
    await expect.poll(count, { timeout: 20_000 }).toBeGreaterThan(before);
  }
});

test('Canopy tree at 1600: one tree, Follow toggles with a plain sentence, Tree and List switch', async ({ page }) => {
  await openChat(page, BIG);
  const tree = await showTree(page);
  await expect(page.getByRole('tree')).toHaveCount(1);
  expect(await tree.getByRole('treeitem').count()).toBeGreaterThan(20);
  const panel = page.getByRole('complementary', { name: 'Canopy panel' });
  const follow = panel.getByRole('button', { name: 'Follow' });
  const was = await follow.getAttribute('aria-pressed');
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', was === 'true' ? 'false' : 'true');
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', was);
  await expect(panel.locator('[title] > span.line-clamp-2')).toHaveText(/^[A-Z][^<>{}]*\.?$/);
  await panel.getByRole('radio', { name: 'List' }).or(panel.getByRole('button', { name: 'List', exact: true })).click();
  await expect(page.getByRole('tree', { name: 'Workers' })).toHaveCount(0);
  await expect(panel.getByLabel('Canopy worker tree')).toBeVisible();
  await panel.getByRole('radio', { name: 'Tree' }).or(panel.getByRole('button', { name: 'Tree', exact: true })).click();
  await expect(page.getByRole('tree', { name: 'Workers' })).toBeVisible();
});

for (const width of [1600, 1024, 768]) {
  test(`tree worker names at ${width} do not overlap, stay in the canvas and are not cut`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openChat(page, BIG);
    const tree = await showTree(page);
    const report = await tree.evaluate((svg) => {
      const canvas = svg.getBoundingClientRect();
      const names = [...svg.querySelectorAll('[data-tree-label] > text:first-of-type')]
        .map((t) => {
          // SVG text has no scroll box: a name line is cut when it is wider than its label box or ends in an ellipsis.
          const room = Number(t.parentElement.querySelector('rect').getAttribute('width'));
          const lines = [...t.querySelectorAll('tspan')];
          return { text: lines.map((l) => l.textContent).join(' '), box: t.getBoundingClientRect(), wide: lines.some((l) => l.getComputedTextLength() > room + 0.5) };
        })
        .filter((n) => n.box.width > 0 && n.box.bottom > canvas.top && n.box.top < canvas.bottom);
      const overlaps = [];
      for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
        const a = names[i].box, b = names[j].box;
        if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) overlaps.push(`${names[i].text} / ${names[j].text}`);
      }
      return {
        count: names.length,
        overlaps,
        outside: names.filter((n) => n.box.left < canvas.left - 0.5 || n.box.right > canvas.right + 0.5).map((n) => n.text),
        cut: names.filter((n) => /\u2026\s*$/.test(n.text) || n.wide).map((n) => n.text),
      };
    });
    expect(report.count).toBeGreaterThan(0);
    expect(report.overlaps, 'names that overlap').toEqual([]);
    expect(report.outside, 'names outside the canvas').toEqual([]);
    expect(report.cut, 'names cut short').toEqual([]);
  });
}

test('Canopy sheet at 1024 takes focus and Escape returns focus to the button', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await openChat(page, SMALL);
  const opener = page.getByRole('button', { name: 'Canopy', exact: true });
  if ((await opener.getAttribute('aria-expanded')) === 'true') {
    await opener.click();
    await expect(opener).toHaveAttribute('aria-expanded', 'false');
  }
  await opener.click();
  const sheet = page.getByRole('dialog', { name: 'Canopy panel' });
  await expect(sheet).toBeVisible();
  await expect.poll(() => sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Canopy', exact: true })).toBeFocused();
});

test('Theme set to Light persists across a reload', async ({ page }) => {
  await page.goto(`${base}/?view=settings`);
  const theme = page.getByRole('radiogroup', { name: 'Theme' }).or(page.getByRole('group', { name: 'Theme' })).first();
  await theme.getByText('Light', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const light = page.getByRole('radiogroup', { name: 'Theme' }).or(page.getByRole('group', { name: 'Theme' })).first().getByText('Light', { exact: true });
  await expect(light.locator('xpath=ancestor-or-self::*[@aria-checked or @aria-pressed][1]')).toHaveAttribute(/aria-(checked|pressed)/, 'true').catch(async () => {
    const el = light.locator('xpath=ancestor-or-self::*[@aria-checked or @aria-pressed][1]');
    expect((await el.getAttribute('aria-checked')) ?? (await el.getAttribute('aria-pressed'))).toBe('true');
  });
});

test('New chat page opens without sending', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await page.getByRole('button', { name: /^New chat/ }).first().click();
  await expect(page.getByLabel('First prompt')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: /What should we work on/ })).toBeVisible();
});

test('Home to chat to Board, then Back twice returns to the chat and Home', async ({ page }) => {
  await page.goto(`${base}/?view=home`);
  await page.locator(`[data-chat="${SMALL}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(SMALL)));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/core release notes/i);
  await page.getByRole('navigation', { name: 'Canopy' }).getByRole('button', { name: /Board/ }).click();
  await expect(page).toHaveURL(/view=board/);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(encodeURIComponent(SMALL)));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/core release notes/i);
  await page.goBack();
  await expect(page).not.toHaveURL(/chat=/);
  await expect(page).not.toHaveURL(/view=board/);
});

for (const width of [1024, 768]) {
  test(`no horizontal overflow at ${width} on home, chat, board, settings and health`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const pages = { home: '/?view=home', chat: `/?chat=${encodeURIComponent(BIG)}`, board: '/?view=board', settings: '/?view=settings', health: '/?view=health' };
    for (const [name, url] of Object.entries(pages)) {
      await page.goto(base + url);
      await expect(page.locator('main').first()).toBeVisible();
      await page.waitForTimeout(800);
      await noOverflow(page, `${name} at ${width}`);
    }
  });
}

test('archive and unarchive a chat survive a server restart', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Canopy' });
  const restart = async () => { const p = port; await page.goto('about:blank'); await stop(); await start(p); expect(port).toBe(p); };
  await page.goto(`${base}/?view=home`);
  const row = page.locator(`button[data-chat="${OTHER}"]`);
  await row.hover();
  await page.locator(`[data-more="${OTHER}"]`).click();
  await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
  await expect(row).toHaveCount(0);
  await restart();
  await page.goto(`${base}/?view=home`);
  await nav.getByRole('button', { name: /^Archived/ }).click();
  await expect(row).toBeVisible();
  await row.hover();
  await page.locator(`[data-more="${OTHER}"]`).click();
  await page.getByRole('menuitem', { name: 'Unarchive' }).click();
  await expect(row).toHaveCount(0);
  await restart();
  await page.goto(`${base}/?view=home`);
  await expect(page.locator(`button[data-chat="${OTHER}"]`)).toBeVisible();
  await nav.getByRole('button', { name: /^Archived/ }).click();
  await expect(page.locator(`button[data-chat="${OTHER}"]`)).toHaveCount(0);
});
