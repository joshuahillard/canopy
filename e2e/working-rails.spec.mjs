// Dispatch rails for subagents still working render below the most recent assistant message.
//   cd web && npm run build, then from the repo root: web/node_modules/.bin/playwright test e2e/working-rails.spec.mjs --reporter=line
// Seeds a scratch server (own temp dir, free port): two background workers never stopped, then the reply recorded via Stop.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
const SID = 'rails-a';
const KEY = `${HOST}:${SID}`;
const REPLY = 'Both workers are running in the background.';
const SHOTS = '/tmp/agent-scratch/canopy-rails';
let dir, server, base;
test.describe.configure({ mode: 'serial', retries: 0 });
test.setTimeout(90_000);

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const a = { session_id: SID, cwd: 'C:/work/rails' };

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-rails-'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await hook('UserPromptSubmit', { ...a, prompt: 'Start two background workers' });
  await wait(5);
  for (const [n, id] of [[1, 'ag1'], [2, 'ag2']]) {
    const tid = `tu-agent-${n}`;
    const prompt = `Reason: rails worker ${n}\nRun a background check ${n}.`;
    const input = { prompt, description: `Rails worker ${n}`, subagent_type: 'general', run_in_background: true };
    await hook('PreToolUse', { ...a, tool_name: 'Agent', tool_use_id: tid, tool_input: input });
    await wait(5);
    await hook('PostToolUse', { ...a, tool_name: 'Agent', tool_use_id: tid, tool_input: input, tool_response: { content: [{ type: 'text', text: `Async agent launched successfully. agentId: ${id}` }] } });
    await wait(5);
    await hook('SubagentStart', { ...a, agent_id: id, agent_type: 'general' });
    await wait(5);
    const w = { agent_id: id, agent_type: 'general' };
    const cmd = { command: `echo worker-${n}` };
    await hook('PreToolUse', { ...a, ...w, tool_name: 'Bash', tool_input: cmd, tool_use_id: `tu-w${n}` });
    await wait(5);
    await hook('PostToolUse', { ...a, ...w, tool_name: 'Bash', tool_input: cmd, tool_use_id: `tu-w${n}`, tool_response: { stdout: `worker ${n} output`, stderr: '' } });
    await wait(5);
  }
  await hook('Stop', { ...a, last_assistant_message: REPLY });
  await server.flush();
});

test.afterAll(async () => {
  await server.flush();
  server.closeClients();
  const closed = new Promise((r) => server.close(r));
  server.closeAllConnections();
  await closed;
  fs.rmSync(dir, { recursive: true, force: true });
});

test('working dispatch rails render below the most recent assistant message', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1712, height: 1000 });
  await page.goto(`${base}/?chat=${encodeURIComponent(KEY)}`);
  const log = page.getByRole('log', { name: 'Conversation' });
  await expect(log).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 });
  const reply = log.getByText(REPLY).last();
  await expect(reply).toBeVisible({ timeout: 20_000 });
  // Dispatch rows sit inside the turn's one Worked line, so open it first.
  await log.locator('button[aria-expanded="false"]').filter({ hasText: /^(Working|Worked) · / }).last().click();
  await expect(page.locator('[data-dispatch-agent="ag1"]').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-dispatch-agent="ag2"]').first()).toBeVisible({ timeout: 20_000 });

  const follows = await page.evaluate(({ text }) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let msg = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.includes(text)) msg = n.parentElement;
    return ['ag1', 'ag2'].map((id) => {
      const row = document.querySelector(`[data-dispatch-agent="${id}"]`);
      return { id, follows: !!(msg && row && (msg.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING)) && !row.contains(msg) };
    });
  }, { text: REPLY });
  for (const f of follows) expect(f, `${f.id} follows the reply`).toMatchObject({ follows: true });
  // Both workers are between tool calls (their one step finished), so the moved rails still read as working.
  for (const id of ['ag1', 'ag2']) {
    const rail = page.locator(`[data-dispatch-agent="${id}"]`).first();
    await expect(rail).toHaveAttribute('data-working', 'true');
    await expect(rail.locator('[data-shimmer]').first()).toBeVisible();
  }

  fs.mkdirSync(SHOTS, { recursive: true });
  for (const [w, h] of [[1712, 1000], [2560, 1440]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(() => {
      const s = document.querySelector('[role="log"]')?.closest('[class*="overflow"]') ?? document.scrollingElement;
      for (const el of [s, document.scrollingElement]) if (el) el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(SHOTS, `rails-${w}x${h}.png`) });
  }
});
