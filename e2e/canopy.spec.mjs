// Core screens end-to-end: home, chat, the Canopy tree and sheet, settings, new chat, navigation, narrow widths, archive.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/canopy.spec.mjs --reporter=line
// Seeds synthetic hook events (a 94-worker chat plus two small chats) in a temp dir, served on a free port. Reads no real data.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const BIG_HOST = 'MAIN-PC';
const BIG_ID = '72ac59e7-78e5-45b8-8d3a-7fd6214c42e1';
const BIG = `${BIG_HOST}:${BIG_ID}`;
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
  // Synthetic big chat: 94 workers, each started, run one tool and stopped, written as the jsonl the server replays.
  const lines = [];
  const t0 = Date.now() - 3_600_000;
  const add = (i, event, body) => lines.push(JSON.stringify({ ts: new Date(t0 + i * 1000).toISOString(), host: BIG_HOST, event, session_id: BIG_ID, cwd: 'C:/work/big', ...body }));
  add(0, 'UserPromptSubmit', { prompt: 'Run the big parallel build' });
  for (let w = 0; w < 94; w++) {
    const agent_id = `big-w${w}`;
    add(1 + w * 4, 'SubagentStart', { agent_id, agent_type: 'foreman-worker' });
    add(2 + w * 4, 'PreToolUse', { agent_id, tool_name: 'Read', tool_input: { file_path: `C:/work/big/file${w}.txt` }, tool_use_id: `tu-${w}` });
    add(3 + w * 4, 'PostToolUse', { agent_id, tool_name: 'Read', tool_use_id: `tu-${w}` });
    add(4 + w * 4, 'SubagentStop', { agent_id, last_assistant_message: `Worker ${w} finished.` });
  }
  add(400, 'Stop', { last_assistant_message: 'All 94 workers finished.' });
  fs.writeFileSync(path.join(events, `${new Date(t0).toISOString().slice(0, 10)}.jsonl`), lines.join('\n') + '\n');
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
  const list = page.getByLabel('Agents', { exact: true });
  if (!(await list.isVisible())) {
    const opener = page.getByRole('button', { name: 'Canopy', exact: true });
    if ((await opener.getAttribute('aria-expanded')) !== 'true') await opener.click();
  }
  await expect(list).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => list.getByRole('listitem').count(), { timeout: 20_000 }).toBeGreaterThan(10);
  return list;
};

// These chats come in through hooks, as terminal chats do, so Recents shows them only with the Everywhere filter.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('canopy.chatFilter', JSON.stringify({ everywhere: true }))));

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

test('Agents panel at 1920: one row per worker with a status word, a plain sentence on top, no lanes', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  await openChat(page, BIG);
  const list = await showTree(page);
  expect(await list.getByRole('listitem').count()).toBeGreaterThan(20);
  await expect(list.getByRole('listitem').first()).toContainText(/Running|Waiting on you|Quiet|Failed|Done/);
  const panel = page.getByRole('complementary', { name: 'Canopy panel' });
  await expect(panel.locator('[title] > span.line-clamp-2').first()).toHaveText(/^[A-Z][^<>{}]*\.?$/);
  await expect(panel.getByRole('radio', { name: 'Lanes' })).toHaveCount(0);
  await expect(page.getByRole('tree', { name: 'Workers' })).toHaveCount(0);
});

for (const width of [1600, 1024, 768]) {
  test(`agent names at ${width} do not overlap, stay in the panel and are not cut`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openChat(page, BIG);
    const tree = await showTree(page);
    const report = await tree.evaluate((list) => {
      const box = list.getBoundingClientRect();
      const names = [...list.querySelectorAll('[data-agent-name]')]
        .map((el) => ({ text: el.textContent, box: el.getBoundingClientRect(), wide: el.scrollWidth > el.clientWidth + 0.5 }))
        .filter((n) => n.box.width > 0 && n.box.bottom > box.top && n.box.top < box.bottom);
      const overlaps = [];
      for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
        const a = names[i].box, b = names[j].box;
        if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) overlaps.push(`${names[i].text} / ${names[j].text}`);
      }
      return {
        count: names.length,
        overlaps,
        outside: names.filter((n) => n.box.left < box.left - 0.5 || n.box.right > box.right + 0.5).map((n) => n.text),
        cut: names.filter((n) => /…\s*$/.test(n.text) || n.wide).map((n) => n.text),
      };
    });
    expect(report.count).toBeGreaterThan(0);
    expect(report.overlaps, 'names that overlap').toEqual([]);
    expect(report.outside, 'names outside the panel').toEqual([]);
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
  await page.locator('[data-nav-fold="apps"]').click();
  await page.locator('[data-nav-id="board"]').click();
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
  const show = async (name) => {
    await page.getByRole('button', { name: /^Filter chats/ }).click();
    await page.getByRole('menuitemcheckbox', { name, exact: true }).click();
    await page.keyboard.press('Escape');
  };
  const restart = async () => { const p = port; await page.goto('about:blank'); await stop(); await start(p); expect(port).toBe(p); };
  await page.goto(`${base}/?view=home`);
  const row = page.locator(`button[data-chat="${OTHER}"]`);
  await row.hover();
  await page.locator(`[data-more="${OTHER}"]`).click();
  await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
  await expect(row).toHaveCount(0);
  await restart();
  await page.goto(`${base}/?view=home`);
  await show('Archived');
  await expect(row).toBeVisible();
  await row.hover();
  await page.locator(`[data-more="${OTHER}"]`).click();
  await page.getByRole('menuitem', { name: 'Unarchive' }).click();
  await expect(row).toHaveCount(0);
  await restart();
  await page.goto(`${base}/?view=home`);
  // The filter persists in localStorage across restarts, so go back to the default list first.
  await show('Not archived');
  await expect(page.locator(`button[data-chat="${OTHER}"]`)).toBeVisible();
  await show('Archived');
  await expect(page.locator(`button[data-chat="${OTHER}"]`)).toHaveCount(0);
});

test('a Canopy Seasons tab shows each season once, reads Watching for, has no editor, and opens the Seasons page', async ({ page }) => {
  const now = Date.now(), iso = (ms) => new Date(ms).toISOString();
  const time = { id: 't1', kind: 'time', event: 'schedule', scheduleKind: 'daily', time: '09:00', minute: 0, dayOfWeek: 1, repo: '', branch: '', actor: '' };
  const watch = { ...time, id: 't2', kind: 'github', event: 'issue_opened' };
  const ran = (id, status) => ({ id: `r-${id}`, automationId: id, status, sessionId: null, startedAt: iso(now - 3_600_000), endedAt: iso(now - 3_500_000), error: status === 'failed' ? 'Sample failure' : null, summary: 'Sample result', posted: false, needsInput: false, source: null, trigger: 'scheduled', event: null });
  const season = (id, name, over) => ({ id, name, prompt: 'Fixture only. Check the sample queue.', description: `Sample job for ${name}.`, cwd: '/tmp/sample', canopy: 'garden', owner: 'garden', enabled: true, triggers: [time], nextDue: iso(now + 86_400_000), lastRun: null, lastError: null, created: iso(now - 86_400_000), model: null, ...over });
  const automations = [
    season('a1', 'Sample brief', { lastRun: ran('a1', 'done') }),
    season('a2', 'Sample watch', { triggers: [watch], nextDue: null }),
    season('a3', 'Sample paused', { enabled: false, nextDue: null, lastRun: ran('a3', 'done') }),
    season('a4', 'Sample broken', { lastRun: ran('a4', 'failed') }),
  ];
  const json = (body) => (route) => route.fulfill({ json: body });
  await page.addInitScript(() => localStorage.setItem('canopy.seeded', '1'));
  await page.route(/\/api\/canopies$/, json({ canopies: [{ id: 'garden', name: 'Garden', job: 'Tend the sample garden', color: null, busy: false, nextRun: null, chatId: null }] }));
  await page.route(/\/api\/canopies\/garden$/, json({ id: 'garden', name: 'Garden', color: null, job: 'Tend the sample garden', model: '', effort: '', chatId: null, archived: [] }));
  await page.route(/\/api\/canopies\/garden\/chat$/, json({ chatId: null, events: [], runs: [{ kind: 'season', sessionId: 'sample-run', title: 'Sample brief', startedAt: iso(now - 3_600_000), resultLine: 'Sample result' }] }));
  await page.route(/\/api\/automations$/, (route) => route.request().method() === 'GET' ? route.fulfill({ json: { automations, max: 20 } }) : route.continue());
  await page.goto(`${base}/?view=canopy&id=garden`);
  const panel = page.getByRole('complementary', { name: 'Garden details' });
  await expect(panel.getByText('No runs yet.')).toHaveCount(0);
  await expect(panel.getByText('Sample result')).toBeVisible();
  await panel.getByRole('tab', { name: 'Seasons' }).click();
  for (const name of ['Sample brief', 'Sample watch', 'Sample paused', 'Sample broken']) await expect(panel.getByText(name, { exact: true })).toHaveCount(1);
  await expect(panel.locator('[data-bucket="paused"]').getByText('Sample paused', { exact: true })).toBeVisible();
  await expect(panel.locator('[data-bucket="upcoming"]').getByText('Sample broken', { exact: true })).toBeVisible();
  await expect(panel.getByText('Watching for an issue is opened')).toBeVisible();
  await expect(panel.getByText('No upcoming run')).toHaveCount(0);
  await expect(panel.getByText('Failed', { exact: true })).toBeVisible();
  await expect(panel.locator('textarea')).toHaveCount(0);
  for (const gone of ['Run now', 'Remove', 'New season']) await expect(panel.getByRole('button', { name: gone })).toHaveCount(0);
  await panel.getByRole('button', { name: /Sample watch/ }).click();
  await expect(page).toHaveURL(/view=automations/);
  await expect(page).toHaveURL(/canopy=garden/);
  await expect(page).toHaveURL(/id=a2/);
});
