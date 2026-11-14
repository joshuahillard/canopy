// Follow workers opens the agent panel while two Task subagents are running (1712x1000).
// Run after `cd web && npm run build`: web/node_modules/.bin/playwright test e2e/follow-task.spec.mjs --reporter=line
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
const KEY = `${HOST}:follow-task`;
let dir, server, base;

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const spawnTask = async (s, id) => {
  const prompt = `Reason: follow-task ${id}\nTask: work ${id}`;
  await hook('PreToolUse', { ...s, tool_name: 'Task', tool_use_id: `tu-${id}`, tool_input: { prompt, description: id, subagent_type: 'general' } });
  await hook('SubagentStart', { ...s, agent_id: id, agent_type: 'general' });
  await hook('PreToolUse', { ...s, agent_id: id, agent_type: 'general', tool_name: 'Bash', tool_input: { command: 'sleep 600' }, tool_use_id: `tu-bash-${id}` });
  await wait(5);
};

test.use({ viewport: { width: 1712, height: 1000 }, colorScheme: 'dark' });
test.setTimeout(120_000);

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-follow-task-'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const s = { session_id: 'follow-task', cwd: 'C:/work/follow' };
  await hook('UserPromptSubmit', { ...s, prompt: 'Run two tasks' });
  await spawnTask(s, 'tk1');
  await spawnTask(s, 'tk2');
  await server.flush();
});

test.afterAll(async () => {
  server.closeClients();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Follow workers opens the Canopy panel for two Task workers', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('canopy.settings', JSON.stringify({ theme: 'dark', followWorkers: true }));
    localStorage.setItem('canopy.panel', '0');
  });
  await page.goto(`${base}/?chat=${encodeURIComponent(KEY)}`);
  const panel = page.locator('section[aria-label="Canopy"]');
  await expect(panel).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => panel.evaluate((el) => el.getBoundingClientRect().width), { timeout: 20_000 }).toBeGreaterThan(200);
  await expect(page.locator('[data-follow-viewport] [data-agent-id="tk1"]').first()).toBeVisible();
  await expect(page.locator('[data-follow-viewport] [data-agent-id="tk2"]').first()).toBeVisible();
});