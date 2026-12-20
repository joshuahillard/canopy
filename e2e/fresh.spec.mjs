// Settings > Data > Start fresh: a chat from saved events and a chat from a Claude transcript disappear, and a new chat still shows.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/fresh.spec.mjs
// Everything lives in a scratch folder under the OS temp dir; env overrides keep the run off real Canopy and Claude data.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
let dir, server, base;
const saved = {};
test.use({ viewport: { width: 1712, height: 1000 }, colorScheme: 'dark' });

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});

test.beforeAll(async () => {
  dir = path.join(os.tmpdir(), 'fresh-scratch', `e2e-${process.pid}`);
  const events = path.join(dir, 'events');
  const proj = path.join(dir, 'claude', 'C--scratch-oldwork');
  fs.mkdirSync(events, { recursive: true });
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(path.join(dir, 'codex'), { recursive: true });
  const at = (min) => new Date(Date.now() - min * 60_000).toISOString();
  const rows = [
    { host: HOST, session_id: 'old-events', event: 'UserPromptSubmit', ts: at(30), cwd: 'C:/scratch/eventwork', prompt: 'Summarize the old events chat' },
    { host: HOST, session_id: 'old-events', event: 'Stop', ts: at(29), cwd: 'C:/scratch/eventwork', last_assistant_message: 'Done.' },
  ];
  fs.writeFileSync(path.join(events, `${new Date().toISOString().slice(0, 10)}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  fs.writeFileSync(path.join(proj, 'old-transcript.jsonl'), JSON.stringify({
    type: 'assistant', timestamp: at(20), cwd: 'C:/scratch/oldwork',
    message: { model: 'claude-opus-5-5', id: 'msg_old', role: 'assistant', content: [], usage: { input_tokens: 5000, output_tokens: 800 } },
  }) + '\n');
  for (const [k, v] of Object.entries({
    CLAUDE_PROJECTS: path.join(dir, 'claude'), CODEX_SESSIONS: path.join(dir, 'codex'),
    CANOPY_USAGE_CACHE: path.join(dir, 'usage-cache.json'), CANOPY_CONFIG: path.join(dir, 'canopy.json'),
  })) { saved[k] = process.env[k]; process.env[k] = v; }
  server = createServer({ dataDir: events, sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await server.scanAgentUsage();
});

test.afterAll(async () => {
  server.closeClients();
  const closed = new Promise((r) => server.close(r));
  server.closeAllConnections();
  await closed;
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  fs.rmSync(dir, { recursive: true, force: true });
});

const layout = async (page, name) => {
  await page.goto(`${base}/?view=dashboard`); // the stats dashboard; ?view=home is the new chat composer
  await page.getByRole('button', { name: /^Layout/ }).first().click();
  await page.getByRole('menuitemradio', { name }).click();
};

test('Start fresh hides old chats from events and transcripts, and a new chat still appears', async ({ page }) => {
  await layout(page, 'Overview');
  await expect(page.locator('section:has(#dg-timeline)')).toContainText('Summarize the old events chat');
  await layout(page, 'Cost');
  await expect(page.locator('section:has(#dm-chats)')).toContainText('Claude chat in', { timeout: 30_000 });

  await page.goto(`${base}/?view=settings&section=data`);
  await expect(page.getByRole('tab', { name: 'Data' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Start fresh' }).click();
  await expect(page.getByRole('group', { name: 'Confirm start fresh' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Start fresh' })).toBeVisible();
  expect((await (await fetch(`${base}/api/setup`)).json()).historySince).toBeNull();

  await page.getByRole('button', { name: 'Start fresh' }).click();
  // Data.tsx reloads the page once the PUT resolves; let that load land before navigating.
  const reloaded = page.waitForEvent('load');
  await page.getByRole('button', { name: 'Hide old chats' }).click();
  await reloaded;
  await expect.poll(async () => (await (await fetch(`${base}/api/setup`)).json()).historySince).not.toBeNull();

  await hook('UserPromptSubmit', { session_id: 'new-chat', cwd: 'C:/scratch/newwork', prompt: 'Brand new chat after the cutoff' });
  await hook('Stop', { session_id: 'new-chat', last_assistant_message: 'Hello.' });
  await server.flush();

  await layout(page, 'Overview');
  await expect(page.locator('section:has(#dg-timeline)')).toContainText('Brand new chat after the cutoff');
  await expect(page.locator('section:has(#dg-timeline)')).not.toContainText('Summarize the old events chat');
  await layout(page, 'Cost');
  // Dashboard widgets count all history (DASH-V2.md), so the old chat's cost stays; only chat lists hide it.
  await expect(page.locator('section:has(#dm-chats)')).toContainText('Claude chat in', { timeout: 30_000 });
  await expect(page.getByText('Summarize the old events chat')).toHaveCount(0);
});
