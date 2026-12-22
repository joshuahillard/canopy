// Status bar and terminal panel end-to-end: usage meter, popovers, real PTY, tabs, dock, upgrade refusals.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/statusbar.spec.mjs --reporter=line
// Non-loopback remote refusal needs a non-loopback client, so server/terminal.test.mjs covers it.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server/server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = 'TEST-PC';
const CHAT = `${HOST}:sb-a`;
let dir, server, base, port;
test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1712, height: 1000 }, screenshot: 'only-on-failure' });
test.setTimeout(90_000);

const limits = {
  get: async () => ({
    status: 'ok', plan: 'max', account: 'test@example.com',
    session: { usedPercent: 30, resetsAt: new Date(Date.now() + 2 * 3600_000).toISOString() },
    weekly: { usedPercent: 42, resetsAt: new Date(Date.now() + (6 * 60 + 44) * 60_000).toISOString() },
    updatedAt: Date.now(),
  }),
};
const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-statusbar-'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions'), limits });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  base = `http://127.0.0.1:${port}`;
  const a = { session_id: 'sb-a', cwd: ROOT };
  await hook('UserPromptSubmit', { ...a, prompt: 'Check the status bar' });
  await wait(5);
  await hook('Stop', { ...a, last_assistant_message: 'Status bar checked.' });
  await server.flush();
});

// A shell outlives its page, so each test starts with none.
test.afterEach(() => { for (const t of [...server.terminals]) t.kill(); });

test.afterAll(async () => {
  await server.flush();
  server.closeClients();
  const closed = new Promise((r) => server.close(r));
  server.closeAllConnections();
  await closed;
  fs.rmSync(dir, { recursive: true, force: true });
});

const openChat = async (page) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(CHAT)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('status-bar')).toBeVisible();
};
const openTerminal = async (page) => {
  const panel = page.getByTestId('terminal-panel');
  if (!(await panel.isVisible())) await page.getByTestId('terminal-button').click();
  await expect(panel).toBeVisible();
  return panel;
};

test('status bar shows usage, terminal and model buttons', async ({ page }) => {
  await openChat(page);
  await expect(page.getByTestId('usage-button')).toContainText('58%');
  await expect(page.getByTestId('terminal-button')).toBeVisible();
  await expect(page.getByTestId('model-button')).toBeVisible();
});

test('usage bubble shows remaining and used, Escape closes it; model button opens its popover', async ({ page }) => {
  await openChat(page);
  await page.getByTestId('usage-button').click();
  const bubble = page.getByTestId('usage-bubble');
  await expect(bubble).toBeVisible();
  await expect(bubble).toContainText('Claude Code usage');
  await expect(bubble).toContainText('70% left');
  await expect(bubble).toContainText('30% used');
  await expect(bubble).toContainText('58% left');
  await expect(bubble).toContainText('42% used');
  await page.keyboard.press('Escape');
  await expect(bubble).toBeHidden();
  await page.getByTestId('model-button').click();
  await expect(page.getByTestId('model-popover')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('terminal runs a real shell command', async ({ page }) => {
  await openChat(page);
  await page.getByTestId('terminal-button').click();
  await expect(page.getByTestId('terminal-panel')).toBeVisible();
  await expect(page.getByTestId('terminal-tab')).toHaveCount(1);
  await page.getByTestId('terminal-view').click();
  // PowerShell starts slowly: wait for the prompt connection before typing.
  await expect.poll(() => server.terminals.size, { timeout: 15_000 }).toBe(1);
  await wait(2000);
  await page.keyboard.type('echo canopy-e2e-ok');
  await page.keyboard.press('Enter');
  const rows = page.locator('.xterm-rows');
  // The typed command line and the echoed output both contain the marker.
  await expect.poll(async () => ((await rows.innerText()).match(/canopy-e2e-ok/g) || []).length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
});

const typed = async (page, text) => {
  await page.getByTestId('terminal-view').click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
};
const screen = (page) => page.locator('.xterm-rows').innerText();

test('an open-terminal request opens the panel in its folder and runs its command', async ({ page }) => {
  await openChat(page);
  await expect(page.getByTestId('terminal-panel')).toBeHidden();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-term-cwd-'));
  await page.evaluate((cwd) => window.dispatchEvent(new CustomEvent('canopy:open-terminal', { detail: { cwd, command: 'echo ran-$((20+22)); pwd' } })), dir);
  await expect(page.getByTestId('terminal-panel')).toBeVisible();
  await expect.poll(async () => (await screen(page)).includes('ran-42'), { timeout: 15_000 }).toBe(true);
  expect((await screen(page)).replace(/\s+/g, '')).toContain(dir.replace(/\s+/g, ''));
  await expect(page.getByTestId('terminal-tab')).toHaveCount(1);
  // The same folder without a command focuses the tab instead of adding one.
  await page.evaluate((cwd) => window.dispatchEvent(new CustomEvent('canopy:open-terminal', { detail: { cwd } })), dir);
  await expect(page.getByTestId('terminal-tab')).toHaveCount(1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the terminal takes focus when opened, and the shortcut toggles it', async ({ page }) => {
  await openChat(page);
  await page.keyboard.press('Meta+Alt+t');
  await expect(page.getByTestId('terminal-panel')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('.xterm') !== null), { timeout: 15_000 }).toBe(true);
  await page.keyboard.press('Meta+Alt+t');
  await expect(page.getByTestId('terminal-panel')).toBeHidden();
});

test('a reload keeps the shell and what it printed; hiding keeps it alive', async ({ page }) => {
  test.skip(process.platform === 'win32', 'PowerShell has no export');
  await openChat(page);
  await openTerminal(page);
  await expect.poll(() => server.terminals.size, { timeout: 15_000 }).toBe(1);
  await typed(page, 'export KEPT=still-here; echo mark-$KEPT');
  await expect.poll(async () => (await screen(page)).includes('mark-still-here'), { timeout: 15_000 }).toBe(true);
  await page.getByLabel('Close terminal panel').click();
  await expect(page.getByTestId('terminal-panel')).toBeHidden();
  expect(server.terminals.size).toBe(1);
  await page.reload();
  await expect(page.getByTestId('status-bar')).toBeVisible();
  await openTerminal(page);
  await expect.poll(async () => (await screen(page)).includes('mark-still-here'), { timeout: 15_000 }).toBe(true);
  await typed(page, 'echo back-$KEPT');
  await expect.poll(async () => (await screen(page)).includes('back-still-here'), { timeout: 15_000 }).toBe(true);
  expect(server.terminals.size).toBe(1);
});

test('Ctrl-C stops a running command, and exit shows the status', async ({ page }) => {
  await openChat(page);
  await openTerminal(page);
  await expect.poll(() => server.terminals.size, { timeout: 15_000 }).toBe(1);
  await typed(page, 'sleep 60');
  await wait(500);
  await page.keyboard.press('Control+c');
  await typed(page, 'echo alive-after-c');
  await expect.poll(async () => ((await screen(page)).match(/alive-after-c/g) || []).length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  await typed(page, 'exit 7');
  await expect.poll(async () => (await screen(page)).includes('process exited with code 7'), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => server.terminals.size, { timeout: 15_000 }).toBe(0);
});

test('terminal fits the panel at 2560x1440 and resizes the shell with it', async ({ page }) => {
  test.skip(process.platform === 'win32', 'PowerShell has no stty');
  await page.setViewportSize({ width: 2560, height: 1440 });
  await openChat(page);
  await openTerminal(page);
  await expect.poll(() => server.terminals.size, { timeout: 15_000 }).toBe(1);
  await typed(page, 'stty size');
  const box = await page.getByTestId('terminal-view').boundingBox();
  expect(box.width).toBeGreaterThan(1800);
  await expect.poll(async () => { const m = (await screen(page)).match(/^(\d+) (\d+)$/m); return m ? Number(m[2]) : 0; }, { timeout: 15_000 }).toBeGreaterThan(200);
});

test('add and close terminal tabs track server terminals', async ({ page }) => {
  await openChat(page);
  await openTerminal(page);
  await expect(page.getByTestId('terminal-tab')).toHaveCount(1);
  await page.getByTestId('terminal-add').click();
  await expect(page.getByTestId('terminal-tab')).toHaveCount(2);
  await expect.poll(() => server.terminals.size, { timeout: 15_000 }).toBe(2);
  await page.getByTestId('terminal-close').last().click();
  await expect(page.getByTestId('terminal-tab')).toHaveCount(1);
  await expect.poll(() => server.terminals.size, { timeout: 15_000 }).toBe(1);
});

test('dock left persists across reload', async ({ page }) => {
  await openChat(page);
  const panel = await openTerminal(page);
  await page.getByLabel('Dock left', { exact: true }).click();
  await expect(panel).toHaveAttribute('data-dock', 'left');
  await page.reload();
  await expect(page.getByTestId('status-bar')).toBeVisible();
  const again = await openTerminal(page);
  await expect(again).toHaveAttribute('data-dock', 'left');
  await page.getByLabel('Dock bottom', { exact: true }).click();
  await expect(again).toHaveAttribute('data-dock', 'bottom');
});

test('terminal panel and status bar edges match the center column, Canopy panel open and closed', async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 1000 });
  for (const open of ['1', '0']) {
    await page.addInitScript((v) => localStorage.setItem('canopy.panel', v), open);
    await openChat(page);
    await openTerminal(page);
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const box = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return [b.left, b.right]; };
      return { center: box('.aw-center'), term: box('[data-testid=terminal-panel]'), bar: box('[data-testid=status-bar]') };
    });
    for (const k of ['term', 'bar']) for (const i of [0, 1]) expect(Math.abs(r[k][i] - r.center[i])).toBeLessThanOrEqual(1);
  }
});

const upgrade = (headers) => new Promise((resolve, reject) => {
  const req = http.request({
    host: '127.0.0.1', port, path: '/ws/terminal', method: 'GET',
    headers: {
      Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13',
      'Sec-WebSocket-Key': Buffer.from('canopy-e2e-key-16').toString('base64'), ...headers,
    },
  });
  req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
  req.on('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode); });
  req.on('error', reject);
  req.setTimeout(10_000, () => { req.destroy(new Error('upgrade timed out')); });
  req.end();
});

test('terminal socket refuses a cross-site Origin and a missing Origin with 403', async () => {
  expect(await upgrade({ Origin: 'http://evil.example' })).toBe(403);
  expect(await upgrade({})).toBe(403);
});
