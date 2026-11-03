// Vine geometry for opened tool groups, steps and dispatches, against the DOM contract:
//   toggle = button[aria-expanded]; leaf = [data-vine-node]; vine svg = svg[data-tool-rail] (stem x = left + 8);
//   branch root = [data-vine-branch] (own svg[data-tool-rail] as direct child); branch rows = [data-vine-child]; output = pre[data-step-output].
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/vine.spec.mjs --reporter=line
// Seeds a scratch server (own temp dir, free port) with one chat holding: a single-step Bash group, a dispatch with a 3-step worker, and a 3-step Bash group.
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
const firstLine = (s) => s.split('\n').map((t) => t.trim()).filter(Boolean)[0] ?? '';

const openChat = async (page) => {
  await page.goto(`${base}/?chat=${encodeURIComponent(KEY)}`);
  const log = page.getByRole('log', { name: 'Conversation' });
  await expect(log).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 });
  await expect(log.locator('button[aria-expanded]').filter({ hasText: /Sent general/ })).toBeVisible({ timeout: 20_000 });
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

/** Measures the branch opened by `btn` (found through aria-controls) against its parent vine and parent leaf. */
const measure = (btn) => btn.evaluate((button) => {
  const region = document.getElementById(button.getAttribute('aria-controls'));
  const branch = region?.querySelector('[data-vine-branch]');
  if (!branch) return { error: 'no [data-vine-branch] inside the opened region' };
  const ownedBy = (el) => el.closest('[data-vine-branch]');
  const own = [...branch.children].find((c) => c.matches?.('svg[data-tool-rail]'));
  if (!own) return { error: 'branch has no direct-child svg[data-tool-rail]' };
  let parent = region.parentElement;
  while (parent && ![...parent.children].some((c) => c.matches?.('svg[data-tool-rail]'))) parent = parent.parentElement;
  const parentSvg = parent && [...parent.children].find((c) => c.matches?.('svg[data-tool-rail]'));
  if (!parentSvg) return { error: 'no parent svg[data-tool-rail]' };
  const r = (el) => el.getBoundingClientRect();
  const stem = (el) => r(el).left + 8;
  const centre = (el) => r(el).top + r(el).height / 2;
  const parentLeaf = button.querySelector('[data-vine-node]');
  const children = [...branch.querySelectorAll('[data-vine-child]')].filter((c) => ownedBy(c) === branch);
  const rows = children.map((c) => {
    const nodes = [...c.querySelectorAll('[data-vine-node]')].filter((n) => ownedBy(n) === branch);
    return { top: r(c).top, bottom: r(c).bottom, nodes: nodes.map(centre), text: c.innerText.slice(0, 40) };
  });
  const pre = branch.querySelector('pre[data-step-output]');
  const probe = pre && document.elementFromPoint(r(pre).left + 4, r(pre).top + 4);
  return {
    parentStem: stem(parentSvg), branchStem: stem(own),
    svgTop: r(own).top, svgBottom: r(own).bottom,
    parentLeafY: parentLeaf ? centre(parentLeaf) : null,
    rows,
    branchText: branch.innerText,
    buttonText: button.innerText,
    buttonBottom: r(button).bottom,
    pre: pre && { top: r(pre).top, scrollTop: pre.scrollTop, fontSize: parseFloat(getComputedStyle(pre).fontSize), text: pre.innerText, covered: !(probe && (probe === pre || pre.contains(probe))) },
  };
});

/** Clicks the toggle closed and asserts its branch is gone. */
const collapse = async (page, btn) => {
  const id = await btn.getAttribute('aria-controls');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await settle(page);
  const left = await page.evaluate((rid) => document.getElementById(rid)?.querySelector('[data-vine-branch]') ? 1 : 0, id);
  expect(left, 'branch remains after collapse').toBe(0);
};

const check = (m, { single = false } = {}) => {
  expect(m.error, m.error).toBeUndefined();
  expect(m.rows.length, 'branch has data-vine-child rows').toBeGreaterThan(0);
  // 2: stem 22 px right of the parent stem.
  expect(Math.abs(m.branchStem - m.parentStem - 22), `stem offset ${m.branchStem - m.parentStem}`).toBeLessThanOrEqual(3);
  // 3: svg spans from the parent leaf to the last child's centre.
  const last = m.rows.at(-1);
  expect(m.svgBottom, 'svg bottom reaches the last child centre').toBeGreaterThanOrEqual((last.top + last.bottom) / 2 - 0.5);
  expect(m.parentLeafY, 'parent leaf found').not.toBeNull();
  expect(m.svgTop, 'svg top is at or above the parent leaf centre').toBeLessThanOrEqual(m.parentLeafY + 0.5);
  expect(Math.abs(m.svgTop - m.parentLeafY), `svg top ${m.svgTop} vs parent leaf centre ${m.parentLeafY}`).toBeLessThanOrEqual(3);
  // 4: each child has its own leaf inside its box.
  for (const row of m.rows) {
    expect(row.nodes.length, `child "${row.text}" has exactly one own leaf`).toBe(1);
    expect(row.nodes[0], `leaf of "${row.text}" is inside its row (top)`).toBeGreaterThanOrEqual(row.top - 0.5);
    expect(row.nodes[0], `leaf of "${row.text}" is inside its row (bottom)`).toBeLessThanOrEqual(row.bottom + 0.5);
  }
  // 1: a single-step group does not repeat its label; the output is the only child.
  if (single) {
    const label = firstLine(m.buttonText);
    expect(label, 'opening button has a label').not.toBe('');
    expect(m.rows.length, 'single-step branch has only the output child').toBe(1);
    expect(m.branchText.includes(label), `label "${label}" repeated inside the branch`).toBe(false);
  }
};

const checkOutput = (m) => {
  expect(m.pre, 'pre[data-step-output] in the branch').toBeTruthy();
  // 5: first output line is not covered.
  expect(m.pre.top, 'output starts below the opening button').toBeGreaterThanOrEqual(m.buttonBottom - 0.5);
  expect(m.pre.scrollTop).toBe(0);
  expect(m.pre.fontSize, 'output font size').toBeGreaterThanOrEqual(12);
  expect(m.pre.text.includes('{"'), `output shows raw JSON: ${m.pre.text.slice(0, 60)}`).toBe(false);
  expect(m.pre.covered, 'something covers the first output line').toBe(false);
};

for (const vp of [{ width: 1712, height: 1000 }, { width: 1180, height: 900 }]) {
  test.describe(`viewport ${vp.width}`, () => {
    test.beforeEach(async ({ page }) => { await page.setViewportSize(vp); });

    test('chat column width is recorded', async ({ page }) => {
      const log = await openChat(page);
      const w = await log.evaluate((el) => Math.round(el.getBoundingClientRect().width));
      console.log(`viewport ${vp.width}: conversation column ${w}px`);
    });

    test('single-step group', async ({ page }) => {
      const log = await openChat(page);
      const btn = await open(page, log, /single-alpha/);
      const m = await measure(btn);
      check(m, { single: true });
      checkOutput(m);
      await collapse(page, btn);
    });

    test('multi-step group with one step opened (nested branch)', async ({ page }) => {
      const log = await openChat(page);
      const group = await open(page, log, /group-one|3 commands/);
      check(await measure(group));
      const region = page.locator(`#${await group.getAttribute('aria-controls')}`);
      const step = await open(page, region, /group-one/);
      const m = await measure(step);
      check(m, { single: true });
      checkOutput(m);
      check(await measure(group));
      await collapse(page, step);
      await collapse(page, group);
    });

    test('dispatch with worker steps', async ({ page }) => {
      const log = await openChat(page);
      const dispatch = await open(page, log, /Sent general/);
      check(await measure(dispatch));
      const region = page.locator(`#${await dispatch.getAttribute('aria-controls')}`);
      const step = await open(page, region, /worker-one/);
      const m = await measure(step);
      check(m, { single: true });
      checkOutput(m);
      check(await measure(dispatch));
      await collapse(page, step);
      await collapse(page, dispatch);
    });

    test('nested dispatch opens onto the crew worker branch', async ({ page }) => {
      const log = await openChat(page);
      const dispatch = await open(page, log, /Sent general/);
      const wm = await measure(dispatch);
      check(wm);
      const region = page.locator(`#${await dispatch.getAttribute('aria-controls')}`);
      const nested = await open(page, region, /Sent crew|Vine crew/);
      const m = await measure(nested);
      check(m);
      expect(m.rows.slice(0, 2).map((r) => r.text).join('|'), 'crew worker step rows').toMatch(/crew-one.*\|.*crew\.txt/s);
      expect(m.rows.length, 'two steps plus the Result child').toBe(3);
      expect(Math.abs(m.branchStem - wm.branchStem - 22), `nested stem offset ${m.branchStem - wm.branchStem}`).toBeLessThanOrEqual(3);
      check(await measure(dispatch));
      await collapse(page, nested);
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
    const group = log.locator('button[aria-expanded]').filter({ hasText: /shimmer-beta/ }).first();
    await expect(group).toBeVisible();
    await expect(group.locator('[data-shimmer]')).toHaveCount(1);
    expect(await group.locator('[data-shimmer]').innerText(), 'shimmer holds the tool label').toMatch(/shimmer-beta/);
    const row = page.locator(`button[data-chat="${WKEY}"]`);
    await expect(row).toBeVisible();
    const word = row.locator('[data-shimmer]').filter({ hasText: /^Working$/ });
    await expect(word.first()).toBeVisible();
    await expect(row.locator('[data-shimmer]').first()).toBeVisible();
    const afterWord = await word.first().evaluate((el) => {
      const host = el.parentElement;
      return host ? [...host.querySelectorAll('svg')].filter((s) => el.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING).length : -1;
    });
    expect(afterWord, 'plant mark svg after the word Working in the row').toBeGreaterThanOrEqual(1);
    await expect(row.locator('[data-shimmer]').first()).toBeVisible();
    const card = page.getByRole('group', { name: 'Chats working' });
    await expect(card).toBeVisible();
    await expect(card.getByText('Working', { exact: true })).toBeVisible();
    await expect(card.getByRole('img', { name: /^\d+ chats? working$/ })).toBeVisible();
    const rows = await card.locator('button').count();
    expect(await card.locator('svg.cm-bloom').count(), 'one plant mark per working row, none duplicated').toBe(rows);
    expect(await card.locator('.aw-logo-working svg').count(), 'one turning model logo per working row').toBe(rows);
  });
});
