// The chat Worked line: one disclosure per turn, a flat step list, outputs in pre[data-step-output]. The vine itself lives in the Agents panel and sidebar.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/vine.spec.mjs --reporter=line
// Seeds a scratch server (own temp dir, free port) with one chat holding: a Bash call, a dispatch with a 3-step worker, and three more Bash calls in one turn.
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
const SID = 'vine-a';
const KEY = `${HOST}:${SID}`;
let dir, server, base;
test.describe.configure({ mode: 'serial', retries: 0 });
test.setTimeout(90_000);
test.use({ screenshot: 'only-on-failure' });

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const a = { session_id: SID, cwd: 'C:/work/vine' };
const WKEY = `${HOST}:vine-working`;
const b = { session_id: 'vine-working', cwd: 'C:/work/shimmer' };
const out = (tag) => ({ stdout: [1, 2, 3, 4, 5].map((n) => `${tag} output line ${n}`).join('\n'), stderr: '' });
const tool = async (name, id, input, tag, extra = {}) => {
  await hook('PreToolUse', { ...a, ...extra, tool_name: name, tool_input: input, tool_use_id: id });
  await wait(5);
  await hook('PostToolUse', { ...a, ...extra, tool_name: name, tool_input: input, tool_use_id: id, tool_response: out(tag) });
  await wait(5);
};

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-vine-'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await hook('UserPromptSubmit', { ...a, prompt: 'Check the vine' });
  await wait(5);
  await tool('Bash', 'tu-single', { command: 'echo single-alpha' }, 'single');
  const prompt = 'Reason: vine test worker\nRun three small checks.';
  await hook('PreToolUse', { ...a, tool_name: 'Agent', tool_use_id: 'tu-agent', tool_input: { prompt, description: 'Vine worker', subagent_type: 'general' } });
  await wait(5);
  await hook('SubagentStart', { ...a, agent_id: 'ag1', agent_type: 'general' });
  await wait(5);
  const w = { agent_id: 'ag1', agent_type: 'general' };
  await tool('Bash', 'tu-w1', { command: 'echo worker-one' }, 'worker1', w);
  await tool('Read', 'tu-w2', { file_path: 'C:/work/vine/notes.txt' }, 'worker2', w);
  await tool('Bash', 'tu-w3', { command: 'echo worker-three' }, 'worker3', w);
  // Nested dispatch: the worker (ag1) itself sends a crew worker (ag2) with two steps.
  const cprompt = 'Reason: vine crew worker\nRun two crew checks.';
  await hook('PreToolUse', { ...a, ...w, tool_name: 'Agent', tool_use_id: 'tu-crew', tool_input: { prompt: cprompt, description: 'Vine crew', subagent_type: 'crew' } });
  await wait(5);
  await hook('SubagentStart', { ...a, agent_id: 'ag2', agent_type: 'crew' });
  await wait(5);
  const c = { agent_id: 'ag2', agent_type: 'crew' };
  await tool('Bash', 'tu-c1', { command: 'echo crew-one' }, 'crew1', c);
  await tool('Read', 'tu-c2', { file_path: 'C:/work/vine/crew.txt' }, 'crew2', c);
  await hook('SubagentStop', { ...a, ...c, last_assistant_message: 'Crew finished.' });
  await wait(5);
  await hook('PostToolUse', { ...a, ...w, tool_name: 'Agent', tool_use_id: 'tu-crew', tool_input: { prompt: cprompt }, tool_response: { content: [{ type: 'text', text: 'Crew finished.' }] } });
  await wait(5);
  await hook('SubagentStop', { ...a, agent_id: 'ag1', agent_type: 'general', last_assistant_message: 'Worker finished the three checks.' });
  await wait(5);
  await hook('PostToolUse', { ...a, tool_name: 'Agent', tool_use_id: 'tu-agent', tool_input: { prompt }, tool_response: { content: [{ type: 'text', text: 'Worker finished the three checks.' }] } });
  await wait(5);
  await tool('Bash', 'tu-g1', { command: 'echo group-one' }, 'group1');
  await tool('Bash', 'tu-g2', { command: 'echo group-two' }, 'group2');
  await tool('Bash', 'tu-g3', { command: 'echo group-three' }, 'group3');
  await hook('Stop', { ...a, last_assistant_message: 'Vine checks are done.' });
  // Second chat that stays working: prompt and a running Bash call, no PostToolUse, no Stop.
  await hook('UserPromptSubmit', { ...b, prompt: 'Keep working' });
  await wait(5);
  await hook('PreToolUse', { ...b, tool_name: 'Bash', tool_input: { command: 'echo shimmer-beta' }, tool_use_id: 'tu-run' });
  await wait(5);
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

const settle = (page) => page.waitForTimeout(450);
const WORKED = /Worked · \d+ steps?/;

const openChat = async (page) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(KEY)}`);
  const log = page.getByRole('log', { name: 'Conversation' });
  await expect(log).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 });
  await expect(log.locator('button[aria-expanded]').filter({ hasText: WORKED })).toHaveCount(1, { timeout: 20_000 });
  return log;
};

/** Opens a toggle and waits for its region; returns the toggle. */
const open = async (page, scope, name) => {
  const btn = scope.locator('button[aria-expanded]').filter({ hasText: name }).first();
  await btn.scrollIntoViewIfNeeded();
  if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await settle(page);
  return btn;
};

for (const vp of [{ width: 1712, height: 1000 }, { width: 1180, height: 900 }]) {
  test.describe(`viewport ${vp.width}`, () => {
    test.beforeEach(async ({ page }) => { await page.setViewportSize(vp); });

    test('chat column width is recorded', async ({ page }) => {
      const log = await openChat(page);
      const w = await log.evaluate((el) => Math.round(el.getBoundingClientRect().width));
      console.log(`viewport ${vp.width}: conversation column ${w}px`);
    });

    test('one Worked line per turn counts steps and agents, with no indent and no vine', async ({ page }) => {
      const log = await openChat(page);
      const worked = log.locator('button[aria-expanded]').filter({ hasText: WORKED });
      await expect(worked).toHaveText(/Worked · 5 steps · 1 agent/);
      const lefts = await log.evaluate((el) => {
        const button = [...el.querySelectorAll('button[aria-expanded]')].find((b) => /Worked · /.test(b.innerText));
        const reply = [...el.querySelectorAll('.canopy-markdown')].at(-1);
        return { button: button.getBoundingClientRect().left, reply: reply.getBoundingClientRect().left, size: parseFloat(getComputedStyle(button).fontSize) };
      });
      expect(Math.abs(lefts.button - lefts.reply), 'Worked line aligns with the prose left edge').toBeLessThanOrEqual(2);
      expect(lefts.size, 'Worked line meta size').toBeGreaterThanOrEqual(12);
      await expect(log.locator('[data-vine-node], [data-vine-branch], svg[data-tool-rail]')).toHaveCount(0);
    });

    test('expanded list is flat and a step opens its output in light mono text', async ({ page }) => {
      const log = await openChat(page);
      const worked = await open(page, log, WORKED);
      const region = page.locator(`#${await worked.getAttribute('aria-controls')}`);
      await expect(region.locator('[data-vine-branch], [data-vine-node]')).toHaveCount(0);
      await expect(region.getByText(/Ran echo single-alpha/)).toBeVisible();
      await expect(region.getByText(/Sent general/)).toBeVisible();
      await expect(region.getByText(/Sent crew|Vine crew/), 'dispatch rows are flat, not nested').toHaveCount(0);
      const step = await open(page, region, /single-alpha/);
      const pre = page.locator(`#${await step.getAttribute('aria-controls')} pre[data-step-output]`);
      await expect(pre).toContainText('single output line 1');
      const style = await pre.evaluate((el) => { const c = getComputedStyle(el); return { color: c.color, family: c.fontFamily, size: parseFloat(c.fontSize) }; });
      const [r, g, bl] = style.color.match(/\d+/g).map(Number);
      expect(Math.min(r, g, bl), `output colour ${style.color}`).toBeGreaterThanOrEqual(224);
      expect(style.family).toMatch(/JetBrains Mono/);
      expect(style.size).toBeGreaterThanOrEqual(12);
      await step.click();
      await expect(step).toHaveAttribute('aria-expanded', 'false');
    });
  });
}

test.describe('working chat shimmer', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1712, height: 1000 }); });

  test('Working status line, running tool label and chat row shimmer, with leaves blowing past Working', async ({ page }) => {
    await page.goto(`${base}/?chat=${encodeURIComponent(WKEY)}`);
    const log = page.getByRole('log', { name: 'Conversation' });
    await expect(log).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 });
    const status = log.getByRole('status').filter({ hasText: 'Working' });
    await expect(status).toBeVisible({ timeout: 20_000 });
    await expect(status.locator('[data-shimmer]')).toHaveCount(1);
    await expect(status.locator('[data-vine-node]')).toHaveCount(0);
    await expect(status.locator('[data-working-leaves] svg')).toHaveCount(3);
    const group = log.locator('button[aria-expanded]').filter({ hasText: /Working · 1 step/ }).first();
    await expect(group).toBeVisible();
    await expect(group.locator('[data-shimmer]')).toHaveCount(1);
    await group.click();
    await expect(log.locator(`#${await group.getAttribute('aria-controls')}`).locator('[data-shimmer]', { hasText: /^Running echo shimmer-beta/ })).toHaveCount(1);
    const row = page.locator(`button[data-chat="${WKEY}"]`);
    await expect(row).toBeVisible();
    await expect(row.locator('[data-shimmer]').first()).toBeVisible();
    await expect(row.locator('.cn-dot.is-busy')).toHaveCount(1);
    const card = page.getByRole('group', { name: 'Chats working' });
    await expect(card).toBeVisible();
    await expect(card.getByText('Working', { exact: true })).toBeVisible();
    await expect(card.getByRole('img', { name: /^\d+ chats? working$/ })).toBeVisible();
    const rows = await card.locator('button').count();
    expect(await card.locator('svg.cm-bloom').count(), 'one plant mark per working row, none duplicated').toBe(rows);
    expect(await card.locator('svg.duck-waddling').count(), 'one waddling duck per working row').toBe(rows);
  });
});
