// Composer attachments: chips, send, transcript strip, reload.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server/server.mjs';

const expect = baseExpect.configure({ timeout: 20_000 });
const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../server/fixtures/fake-claude.mjs');
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const rm = (p) => { try { fs.rmSync(p, { recursive: true, force: true }); } catch {} };

// Chromium opens a file chooser only while the click's user activation is live (5 s). A loaded full run can starve the
// renderer past that, so the page logs "File chooser dialog can only be shown with a user activation." and no chooser opens.
// Click again until it does; the Attach button must still open the chooser.
const choose = async (page) => {
  let chooser;
  await expect(async () => {
    [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10_000 }), page.getByLabel('Attach files').click()]);
  }).toPass({ timeout: 60_000 });
  return chooser;
};

let dir, server, base, png, txt;
test.use({ viewport: { width: 1712, height: 1000 } });
test.setTimeout(120_000);

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-att-'));
  const dataDir = path.join(dir, 'data');
  const sessionsDir = path.join(dir, 'sessions');
  const cwd = path.join(dir, 'work');
  fs.mkdirSync(cwd);
  server = createServer({ dataDir, sessionsDir, claudeCommand: [process.execPath, FAKE] });
  await listen(server);
  base = `http://127.0.0.1:${server.address().port}`;
  png = path.join(dir, 'tiny.png');
  txt = path.join(dir, 'note.txt');
  fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  fs.writeFileSync(txt, 'hello attach\n');
});

test.afterAll(async () => {
  server.closeClients();
  await server.sessions.shutdown?.();
  await new Promise((r) => server.close(r));
  rm(dir);
});

test('chips and cards styles, send, and transcript strip', async ({ page }) => {
  await page.goto(base);
  await expect(page.getByRole('region', { name: /What should we work on/ })).toBeVisible();
  const folder = page.getByRole('combobox', { name: 'Folder' });
  await folder.fill(path.join(dir, 'work'));
  const pick = async (...files) => {
    await (await choose(page)).setFiles(...files);
  };
  await pick(png);
  await expect(page.getByLabel('Attached files')).toContainText('tiny.png', { timeout: 15_000 });
  await expect(page.locator('.aw-att-chip')).toBeVisible();
  await pick(txt);
  await expect(page.getByLabel('Attached files')).toContainText('note.txt', { timeout: 15_000 });
  await page.getByLabel('First prompt').fill('see attachments');
  const [create] = await Promise.all([
    page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/sessions'),
    page.getByLabel('Send').click(),
  ]);
  // The send must carry both uploaded attachments, not only show them locally.
  expect(create.postDataJSON().attachments).toHaveLength(2);
  await expect(page.getByLabel('Message Canopy')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('.aw-att-strip')).toBeVisible({ timeout: 45_000 });
  const chatUrl = page.url();

  await page.goto(`${base}/?view=settings&section=appearance`);
  await page.getByRole('radio', { name: 'Cards' }).click();
  await page.goto(chatUrl);
  await expect(page.getByLabel('Message Canopy')).toBeVisible({ timeout: 30_000 });
  await (await choose(page)).setFiles(txt);
  await expect(page.locator('.aw-att-card')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.aw-att-card')).toContainText('TXT');
  await expect(page.locator('.aw-att-chip')).toHaveCount(0);

  await page.reload();
  await expect(page.locator('.aw-att-strip')).toBeVisible({ timeout: 30_000 });
});
