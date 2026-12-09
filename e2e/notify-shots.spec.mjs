// Notification hub screenshots at two sizes in dark mode. Writes PNGs to NOTIF_SHOTS_DIR (default /tmp/agent-scratch/notif-hub/shots).
// Run from the repo root after `cd web && node build.mjs`:
//   NOTIF_SHOTS_DIR=/tmp/agent-scratch/notif-hub/shots web/node_modules/.bin/playwright test e2e/notify-shots.spec.mjs --grep "notify shots" --reporter=line
import { test } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { mockInbox } from './inbox.spec.mjs';
import { mockNotify } from './fixtures-notify.mjs';

const SIZES = [[1712, 1000], [2560, 1440]];
const SHOTS = process.env.NOTIF_SHOTS_DIR || '/tmp/agent-scratch/notif-hub/shots';

let scratch, server, base;

test.beforeAll(async () => {
  fs.mkdirSync('/tmp/agent-scratch', { recursive: true });
  scratch = fs.mkdtempSync('/tmp/agent-scratch/canopy-f6-shots-');
  fs.mkdirSync(SHOTS, { recursive: true });
  process.env.CANOPY_CONFIG = path.join(scratch, 'canopy.json');
  server = createServer({ dataDir: path.join(scratch, 'events'), sessionsDir: path.join(scratch, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => {
  server.closeClients();
  const closed = new Promise((r) => server.close(r));
  server.closeAllConnections();
  await closed;
  fs.rmSync(scratch, { recursive: true, force: true });
});

async function openPage(browser, [w, h], url) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: 'dark', reducedMotion: 'no-preference' });
  const page = await context.newPage();
  await mockInbox(page);
  await mockNotify(page);
  await page.goto(url);
  await page.waitForSelector('[data-notif-row]');
  await page.waitForTimeout(1200);
  return { context, page };
}

test.describe('notify shots', () => {
  for (const [w, h] of SIZES) {
    test(`variant A at ${w}x${h}`, { timeout: 60_000 }, async ({ browser }) => {
      const { context, page } = await openPage(browser, [w, h], `${base}/?view=inbox&tab=attention&notif=a`);
      await page.screenshot({ path: path.join(SHOTS, `a-${w}.png`) });
      if (w === 1712) {
        await page.locator('[data-notif-row]').nth(1).click();
        await page.waitForSelector('[data-notif-detail]');
        await page.waitForTimeout(800);
        await page.screenshot({ path: path.join(SHOTS, `a-open-${w}.png`) });
      }
      await context.close();
    });

    test(`variant B at ${w}x${h}`, { timeout: 60_000 }, async ({ browser }) => {
      const { context, page } = await openPage(browser, [w, h], `${base}/?view=inbox&notif=b`);
      await page.screenshot({ path: path.join(SHOTS, `b-${w}.png`) });
      if (w === 1712) {
        await page.locator('[data-notif-row]').first().click();
        await page.waitForSelector('[data-notif-detail]');
        await page.screenshot({ path: path.join(SHOTS, `b-open-${w}.png`) });
      }
      await context.close();
    });
  }
});
