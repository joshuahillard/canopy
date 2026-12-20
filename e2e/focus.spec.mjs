// Focus marks: the palette search input underlines on focus and the find bar marks focus on its frame; the new-chat text box shows no ring.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/focus.spec.mjs --reporter=line
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
let dir, server, base;
test.use({ viewport: { width: 1712, height: 1000 } });
test.setTimeout(60_000);

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});
const border = (loc) => loc.evaluate((el) => getComputedStyle(el).borderTopColor);
const underline = (loc) => loc.evaluate((el) => getComputedStyle(el).textDecorationLine);

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-focus-'));
  fs.mkdirSync(path.join(dir, 'events'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await hook('UserPromptSubmit', { session_id: 'focus-a', cwd: 'C:/work/demo', prompt: 'Check focus marks' });
  await hook('Stop', { session_id: 'focus-a', last_assistant_message: 'Done.' });
  await server.flush();
});
test.afterAll(async () => {
  server.closeClients();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

for (const scheme of ['dark', 'light']) {
  test(`the palette search frame shows focus (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`${base}/?view=home`);
    await page.locator('[data-nav-id="search"]').click();
    const input = page.getByRole('combobox', { name: 'Command palette' });
        await expect(input).toBeVisible();
    await page.waitForTimeout(300);
    await input.blur();
    await page.waitForTimeout(300);
    const blurred = await underline(input);
    await input.focus();
    await page.waitForTimeout(400);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const focused = await underline(input);
    expect(focused).toBe('underline');
    expect(blurred).not.toBe('underline');
    const out = path.join(os.tmpdir(), 'batch3-verify');
    fs.mkdirSync(out, { recursive: true });
    await page.screenshot({ path: path.join(out, `fix-search-${scheme}.png`), clip: { x: 0, y: 0, width: 520, height: 260 } });
  });
}

test('the find bar frame shows focus', async ({ page }) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(`${HOST}:focus-a`)}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+f');
  const bar = page.getByRole('search', { name: 'Find in this chat' });
  await expect(bar).toBeVisible();
  await expect(bar.locator('input')).toBeFocused();
  await page.waitForTimeout(400);
  const focused = await border(bar);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await bar.locator('input').evaluate((el) => el.blur());
  await page.waitForTimeout(400);
  expect(await border(bar)).not.toBe(focused);
});

test('the new-chat text box has no outline when focused', async ({ page }) => {
  await page.goto(base);
  const box = page.getByLabel('First prompt');
  await expect(box).toBeFocused();
  expect(await box.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
});
