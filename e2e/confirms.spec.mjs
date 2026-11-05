// Confirms (Sign out, Uninstall, Update all) do nothing on cancel, and Settings > Data > Show hidden chats undoes Start fresh.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/confirms.spec.mjs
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
  dir = path.join(os.tmpdir(), 'confirms-scratch', `e2e-${process.pid}`);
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


const calls = [];
const mockApis = async (page) => {
  const st = { installed: true, signedIn: true, detail: 'ok' };
  const claude = { id: 'claude', name: 'Claude', icon: 'claude', group: 'AI', auth: 'cli-login', fields: [], status: st, multiAccount: false, actions: [],
    accounts: [{ id: 'default', name: 'Default', default: true, status: st }] };
  await page.route('**/api/connectors', (r) => r.fulfill({ json: [claude] }));
  await page.route('**/api/connectors/claude/signout', (r) => { calls.push('signout'); return r.fulfill({ json: { ok: true } }); });
  await page.route('**/api/config/plugins', (r) => r.fulfill({ json: { installed: [{ id: 'p1', name: 'Demo plugin', enabled: true }], available: [] } }));
  await page.route('**/api/config/plugins/p1/uninstall', (r) => { calls.push('uninstall'); return r.fulfill({ json: { installed: [], available: [] } }); });
  await page.route('**/api/harness-updates', (r) => r.fulfill({ json: { updates: [
    { id: 'claude', label: 'Claude Code', installed: '1.0.0', latest: '1.1.0' }, { id: 'codex', label: 'Codex', installed: '1.0.0', latest: '1.1.0' }] } }));
  await page.route('**/api/harness-updates/*', (r) => { calls.push('update'); return r.fulfill({ json: { ok: true, version: '1.1.0' } }); });
};

const cancelNext = (page) => { const seen = []; page.once('dialog', (d) => { seen.push(d.message()); void d.dismiss(); }); return seen; };

test('cancel on Sign out, Uninstall and Update all does nothing', async ({ page }) => {
  await mockApis(page);

  await page.goto(`${base}/?view=settings&section=providers`);
  const out = page.getByRole('button', { name: 'Sign out' }).first();
  await expect(out).toBeVisible();
  let seen = cancelNext(page);
  await out.click();
  await expect.poll(() => seen.length).toBe(1);
  expect(seen[0]).toMatch(/whole computer, terminal included/);

  await page.goto(`${base}/?view=settings&section=plugins`);
  seen = cancelNext(page);
  await page.getByRole('button', { name: 'Uninstall' }).click();
  await expect.poll(() => seen.length).toBe(1);

  await page.goto(`${base}/?view=home`);
  seen = cancelNext(page);
  await page.getByRole('button', { name: 'Update all' }).click();
  await expect.poll(() => seen.length).toBe(1);

  await page.waitForTimeout(500);
  expect(calls).toEqual([]);
});

test('Show hidden chats undoes Start fresh', async ({ page }) => {
  await fetch(`${base}/api/setup`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ historySince: 'now' }) });
  await page.goto(`${base}/?view=settings&section=data`);
  await page.getByRole('button', { name: 'Show hidden chats' }).click();
  await expect.poll(async () => (await (await fetch(`${base}/api/setup`)).json()).historySince).toBeNull();
});
