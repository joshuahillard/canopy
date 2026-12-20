// Dashboard lane end-to-end tests: usage block graph, day detail, header range, edit mode (size, Tall, remove, gallery),
// saved and shared layouts, daily budget, repo commit list, first run with no history.
// Run from the repo root after `cd web && npm run build`:
//   web/node_modules/.bin/playwright test e2e/dashboard.spec.mjs
// Each run writes Claude Code transcripts dated relative to today into a scratch folder under the OS temp dir,
// points the usage scan at it through CLAUDE_PROJECTS and CODEX_SESSIONS, and serves the built app on a free port.
import { test, expect } from '../web/node_modules/@playwright/test/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';
import { localName } from '../server/setup.mjs';
import AxeBuilder from '../web/node_modules/@axe-core/playwright/dist/index.mjs';

let dir, server, base, vault, notes;
const saved = {};
test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);
test.use({ viewport: { width: 1600, height: 1000 }, colorScheme: 'dark' });

const iso = (daysAgo, hour = 12) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(hour, 0, 0, 0); return d.toISOString(); };
const localDay = (daysAgo) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** One Claude Code transcript: assistant messages on the given days, one Agent dispatch and one Bash call. */
function transcript(cwd, days, scale = 1) {
  const lines = [];
  days.forEach((ago, i) => {
    lines.push({ type: 'user', timestamp: iso(ago, 10), cwd, message: { role: 'user', content: 'go' } });
    lines.push({ type: 'assistant', timestamp: iso(ago, 10), cwd, message: {
      model: i % 2 ? 'claude-sonnet-5-5' : 'claude-opus-5-5', id: `msg_${ago}`, role: 'assistant',
      content: [{ type: 'tool_use', id: `tool_${ago}`, name: i === 0 ? 'Agent' : 'Bash', input: { subagent_type: 'Explore', command: 'ls' } }],
      usage: { input_tokens: 2000 * (i + 1) * scale, output_tokens: 500, cache_read_input_tokens: 10000, cache_creation_input_tokens: 0 },
    } });
    lines.push({ type: 'user', timestamp: iso(ago, 10), cwd, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `tool_${ago}`, is_error: false, content: 'ok' }] } });
  });
  return lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
}

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-dash-'));
  vault = path.join(dir, 'vault').split(path.sep).join('/');
  notes = path.join(dir, 'notes').split(path.sep).join('/');
  fs.mkdirSync(vault, { recursive: true });
  fs.mkdirSync(notes, { recursive: true });
  const claude = path.join(dir, 'claude', 'C--work-demo');
  fs.mkdirSync(claude, { recursive: true });
  fs.mkdirSync(path.join(dir, 'codex'), { recursive: true });
  fs.writeFileSync(path.join(claude, 'dash-e2e-1.jsonl'), transcript('C:/work/demo', [1, 2, 3, 9, 40]));
  fs.writeFileSync(path.join(claude, 'dash-e2e-2.jsonl'), transcript('C:/work/other', [1, 5]));
  // One expensive day, so the Typical days scale has a spike to cut.
  fs.writeFileSync(path.join(claude, 'dash-e2e-3.jsonl'), transcript('C:/work/spike', [4], 400));
  fs.writeFileSync(path.join(dir, 'canopy.json'), JSON.stringify({ version: 1, user: 'Josh', setupDone: true, machines: [{ name: localName(), label: 'Main-PC', local: true }] }));
  for (const [k, v] of Object.entries({
    CLAUDE_PROJECTS: path.join(dir, 'claude'), CODEX_SESSIONS: path.join(dir, 'codex'),
    CANOPY_USAGE_CACHE: path.join(dir, 'usage-cache.json'),
  })) { saved[k] = process.env[k]; process.env[k] = v; }
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  // Warm the usage scan so the page gets finished numbers.
  for (let i = 0; i < 50; i++) {
    const u = await (await fetch(`${base}/api/usage`)).json();
    if (!u.scanning && u.days.length) break;
    await new Promise((r) => setTimeout(r, 100));
  }
});

test.afterAll(async () => {
  server.closeClients();
  await new Promise((r) => server.close(r));
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  fs.rmSync(dir, { recursive: true, force: true });
});

// Overview is the lean default (no cost widgets); the Cost layout holds the cost widgets.
const pickLayout = async (page, name) => {
  await page.getByRole('button', { name: /^Layout/ }).first().click();
  await page.getByRole('menuitemradio', { name }).click();
  // The menu fades out; axe on a half-faded item reports false contrast failures under load.
  await expect(page.getByRole('menu')).toHaveCount(0);
};
const edit = async (page) => {
  await page.getByRole('button', { name: 'Layout and edit' }).click();
  await page.getByRole('menuitem', { name: 'Edit dashboard' }).click();
};
const open = async (page, layout = 'Overview') => {
  await page.goto(`${base}/?view=dashboard`);
  await pickLayout(page, layout);
  if (layout === 'Cost') await expect(page.locator('[data-widget="costToday"]')).toBeVisible();
  else await expect(page.locator('[data-widget="usageGraph"] .dg-bg-cell').first()).toBeVisible();
};
const COST_WIDGETS = ['costToday', 'costByDay', 'topChats', 'cache', 'month', 'costByProject'];
const dialogAxe = async (page) => (await new AxeBuilder({ page }).analyze()).violations
  .filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`);
const factsJson = () => {
  const row = (d, session, engine, model, folder, project, cost) => ({ day: localDay(d), hour: 10, session, engine, host: localName(), model, folder, project, input: 3000, output: 800, cacheWrite: 0, cacheRead: 5000, cost, msgs: 4 });
  return {
    generatedAt: Date.now(), historySince: null,
    rows: [
      row(1, 's1', 'claude', 'claude-opus-5-5', vault, 'Canopy', 2.5),
      row(2, 's1', 'claude', 'claude-opus-5-5', vault, 'Canopy', 1.5),
      row(1, 's2', 'codex', 'gpt-6.1-sol', notes, 'Library Nook', 0),
    ],
    sessions: {
      s1: { title: 'Build the dashboard', project: 'Canopy', folder: vault, engine: 'claude', host: localName(), started: iso(2, 9), last: iso(1, 11), agentMinutes: 120, old: false },
      s2: { title: 'Notes pass', project: 'Library Nook', folder: notes, engine: 'codex', host: localName(), started: iso(1, 9), last: iso(1, 10), agentMinutes: 30, old: false },
    },
    activeMinutes: { [localDay(1)]: 150, [localDay(2)]: 60 },
    tools: [{ day: localDay(1), session: 's1', tool: 'Bash', calls: 10, errors: 2 }],
    agents: [{ day: localDay(1), session: 's1', agent: 'Explore', ok: 3, failed: 1 }],
  };
};

test('usage block graph shows the scanned days and opens a day with Enter', async ({ page }) => {
  await open(page);
  const graph = page.locator('[data-widget="usageGraph"]');
  await expect(graph).toContainText('7 active days');
  await graph.getByRole('button', { name: /^About Usage/ }).focus();
  await expect(graph.getByRole('tooltip')).toContainText('Read from 3 Claude Code transcripts');
  await expect(graph.locator(`.dg-bg-cell[data-day="${localDay(1)}"]`)).toHaveAttribute('aria-label', /tokens|K|M|\d/);
  const svg = graph.locator('.dg-bg-svg');
  await svg.focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  const detail = page.getByRole('region', { name: /^Usage on / });
  await expect(detail).toContainText('Opus 5.5');
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);
  await expect(svg).toBeFocused();
});

test('explanations live in tooltips that open on hover and focus', async ({ page }) => {
  await open(page);
  const tools = page.locator('[data-widget="tools"]');
  const tip = tools.locator('.dg-info-tip');
  await expect(tip).toBeHidden();
  const icon = tools.getByRole('button', { name: /^About Tools/ });
  await expect(icon).toHaveAttribute('aria-describedby', await tip.getAttribute('id'));
  await icon.hover();
  await expect(tip).toContainText('Codex logs do not mark failed calls');
  await page.mouse.move(0, 0);
  await expect(tip).toBeHidden();
  await icon.focus();
  await expect(tip).toBeVisible();
});

test('cost chart, model table, agent results and tools reflect the transcripts', async ({ page }) => {
  await open(page);
  await expect(page.locator('[data-widget="models"]')).toContainText('Sonnet 5.5');
  await expect(page.locator('[data-widget="agentOutcomes"]')).toContainText('Explore');
  await expect(page.locator('[data-widget="tools"]')).toContainText('Bash');
  await expect(page.locator('[data-widget="folders"]')).toContainText('work/demo');
});

test('header range sets every widget and Mixed returns after one changes', async ({ page }) => {
  await open(page, 'Cost');
  const seven = page.getByRole('radio', { name: '7 days' });
  await seven.click();
  await expect(seven).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-widget="costToday"]')).toContainText('Estimated cost, 7 days');
  await edit(page);
  await page.locator('[data-widget="costByDay"]').getByRole('combobox', { name: /time range$/ }).selectOption('days90');
  await page.getByRole('button', { name: 'Done' }).last().click();
  await expect(seven).toHaveAttribute('aria-checked', 'false');
});

test('edit mode resizes, makes a list Tall, removes and re-adds a widget, and saves a layout that survives reload', async ({ page }) => {
  await open(page);
  await edit(page);
  await page.getByRole('button', { name: 'By model size Large' }).click();
  await expect(page.locator('[data-widget="models"]')).toHaveAttribute('data-size', '3');
  await page.getByRole('button', { name: 'Tall Busiest folders' }).click();
  await expect(page.getByRole('button', { name: 'Tall Busiest folders' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Remove Tools agents use from dashboard' }).click();
  await expect(page.locator('[data-widget="tools"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add Tools agents use' }).click();
  await expect(page.locator('[data-widget="tools"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Save as new' }).click();
  await page.getByRole('textbox', { name: 'New layout name' }).fill('E2E layout');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Done' }).last().click();
  await page.reload();
  await page.getByRole('button', { name: 'Layout and edit' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'E2E layout' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-widget="models"]')).toHaveAttribute('data-size', '3');
});

test('a copied layout pastes back under a free name and bad text is refused', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await edit(page);
  await page.getByRole('button', { name: 'Copy layout' }).click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(JSON.parse(text).canopyLayout).toBe(1);
  await page.getByRole('button', { name: 'Paste layout' }).click();
  const input = page.getByRole('textbox', { name: 'Paste a layout a teammate copied' });
  await input.fill('not a layout');
  await page.getByRole('button', { name: 'Add layout' }).click();
  await expect(page.getByRole('alert')).toContainText('That is not a Canopy layout.');
  await input.fill(text);
  await page.getByRole('button', { name: 'Add layout' }).click();
  await expect(page.getByRole('button', { name: /^Layout: .*\(shared\)$/ })).toBeVisible();
});

test('the default Typical days scale cuts the spike and lists it; All days shows it whole', async ({ page }) => {
  await open(page, 'Cost');
  const chart = page.locator('[data-widget="costByDay"]');
  await expect(chart.locator('.recharts-surface').first()).toBeVisible();
  await expect(chart).toContainText('Above the scale:');
  await chart.getByRole('radio', { name: 'All days' }).click();
  await expect(chart).not.toContainText('Above the scale');
});

test('a chart chunk that fails to load leaves Home up with a reload link', async ({ page }) => {
  await page.route(/chunk-.*\.js$/, async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    if (body.includes('recharts')) return route.abort();
    return route.fulfill({ response: res, body });
  });
  await open(page, 'Cost');
  await expect(page.locator('[data-widget="costByDay"]')).toContainText('This chart could not load.');
  await expect(page.locator('[data-widget="costToday"]')).toBeVisible();
});

test('a daily budget draws on the cost chart and the month tile', async ({ page }) => {
  await open(page, 'Cost');
  await page.getByRole('button', { name: 'Set daily budget' }).click();
  await page.getByRole('textbox', { name: /Daily budget in dollars/ }).fill('20');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-widget="costByDay"]')).toContainText('Budget $20.00/day');
  await expect(page.locator('[data-widget="month"]')).toContainText('$20.00 a day');
});

test('a repo day opens its commit list and Escape returns to the graph', async ({ page }) => {
  await open(page);
  const all = page.locator('[data-repo-row="all"]');
  // Wait for the repo answer: a graph, or the empty message when this checkout has no commits in the past year.
  await expect(page.locator('[data-widget="repoGraphs"] .dg-repo-list .dg-bg-svg, [data-widget="repoGraphs"] .hm-empty').first()).toBeVisible({ timeout: 45_000 });
  test.skip(await all.count() === 0, 'no commits in the past year in this checkout');
  // The repo holding this server always has commits; open its newest day that has any.
  const days = await all.locator('.dg-bg-cell').evaluateAll((cells) => cells
    .filter((c) => !/: 0 commits$/.test(c.getAttribute('aria-label') ?? '')).map((c) => c.getAttribute('data-day')));
  test.skip(days.length === 0, 'no commits in the past year in this checkout');
  await all.locator(`.dg-bg-cell[data-day="${days.at(-1)}"]`).click();
  const list = page.getByRole('region', { name: /^Commits on / });
  await expect(list.locator('.dg-commit').first()).toBeVisible();
  await list.getByRole('button', { name: 'Close' }).click();
  await expect(list).toHaveCount(0);
  // Each repo is a weekly strip; its name opens the daily calendar.
  const first = page.locator('.dg-strips li').first();
  await expect(first.locator('.dg-week-strip rect')).toHaveCount(53);
  await first.locator('.dg-strip-name').click();
  await expect(first.locator('.dg-strip-name')).toHaveAttribute('aria-expanded', 'true');
  await expect(first.locator('.dg-bg-svg')).toBeVisible();
});

test('dashboard, edit mode, Data sets and Add chart have no serious or critical axe violations', { timeout: 90_000 }, async ({ page }) => {
  await open(page);
  expect(await dialogAxe(page)).toEqual([]);
  await edit(page);
  expect(await dialogAxe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Data sets', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Data sets' })).toBeVisible();
  expect(await dialogAxe(page)).toEqual([]);
  await page.getByRole('button', { name: 'New data set' }).click();
  expect(await dialogAxe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Add chart' }).click();
  await expect(page.getByRole('dialog', { name: 'Add chart' })).toBeVisible();
  expect(await dialogAxe(page)).toEqual([]);
});

test.describe('light theme', () => {
  test.use({ colorScheme: 'light' });
  test('dashboard has no serious or critical axe violations in light', async ({ page }) => {
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const bad = (await new AxeBuilder({ page }).analyze()).violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`);
    expect(bad).toEqual([]);
  });
});

test('layout menu lists Overview and Cost, not Everything; Overview has no cost widgets and Cost has them', async ({ page }) => {
  await page.goto(`${base}/?view=dashboard`);
  await page.getByRole('button', { name: 'Layout and edit' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Overview' })).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: 'Cost' })).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: 'Everything' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await pickLayout(page, 'Overview');
  await expect(page.locator('[data-widget="usageGraph"]')).toBeVisible();
  for (const id of COST_WIDGETS) await expect(page.locator(`[data-widget="${id}"]`)).toHaveCount(0);
  expect(await page.locator('.hm-dash-grid [data-widget]').first().getAttribute('data-widget')).toBe('repoGraphs');
  const models = page.locator('[data-widget="models"]');
  if (await models.count()) {
    await expect(models).toContainText('Sonnet 5.5');
    await expect(models).not.toContainText(/\$|Cost/);
  }
  const folders = page.locator('[data-widget="folders"]');
  if (await folders.count()) await expect(folders).not.toContainText(/\$|Cost/);
  await pickLayout(page, 'Cost');
  for (const id of COST_WIDGETS) await expect(page.locator(`[data-widget="${id}"]`)).toHaveCount(1);
  if (await models.count()) await expect(models).toContainText('Cost');
});

test('layout menu works from the keyboard: focus, arrows, Tab and Shift+Tab leave in order, a pick returns focus', async ({ page }) => {
  await page.goto(`${base}/?view=dashboard`);
  await expect(page.locator('[data-widget="usageGraph"] .dg-bg-cell').first()).toBeVisible();
  const trigger = page.getByRole('button', { name: 'Layout and edit' });
  const items = page.getByRole('menuitemradio');
  const menu = page.getByRole('menu', { name: 'Layouts' });
  // Tab-order neighbours of the trigger, read while the menu is closed.
  const around = await page.evaluate(() => {
    const t = document.querySelector('button[aria-label="Layout and edit"]');
    const tabbable = Array.from(document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]'))
      .filter((e) => !e.disabled && e.tabIndex >= 0 && e.getClientRects().length);
    const i = tabbable.indexOf(t);
    const id = (e) => { e.setAttribute('data-kbd', e === tabbable[i - 1] ? 'prev' : 'next'); return true; };
    id(tabbable[i - 1]); id(tabbable[i + 1]);
    return i;
  });
  expect(around).toBeGreaterThan(0);
  const reopen = async () => { await trigger.focus(); await page.keyboard.press('Enter'); await expect(menu).toBeVisible(); };

  await reopen();
  await expect(page.locator('[role="menuitemradio"]:focus')).toHaveCount(1);
  await expect(page.locator('[role="menuitemradio"]:focus')).toHaveAttribute('aria-checked', 'true');
  const first = await page.evaluate(() => Array.from(document.querySelectorAll('[role="menuitemradio"]')).indexOf(document.activeElement));
  await page.keyboard.press('ArrowDown');
  const second = await page.evaluate(() => Array.from(document.querySelectorAll('[role="menuitemradio"]')).indexOf(document.activeElement));
  expect(second).toBe((first + 1) % await items.count());

  await page.keyboard.press('Tab');
  await expect(menu).toHaveCount(0);
  await expect(page.locator('[data-kbd="next"]')).toBeFocused();

  await reopen();
  await page.keyboard.press('Shift+Tab');
  await expect(menu).toHaveCount(0);
  await expect(page.locator('[data-kbd="prev"]')).toBeFocused();

  await reopen();
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('a saved layout with active Everything loads as Overview', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('canopy.seeded')) {
      localStorage.setItem('canopy.seeded', '1');
      localStorage.setItem('canopy.dashboard.layouts.v1', JSON.stringify({ active: 'Everything', saved: {} }));
    }
  });
  await page.goto(`${base}/?view=dashboard`);
  await expect(page.locator('[data-widget="usageGraph"]')).toBeVisible();
  for (const id of COST_WIDGETS) await expect(page.locator(`[data-widget="${id}"]`)).toHaveCount(0);
  await page.getByRole('button', { name: 'Layout and edit' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Overview' })).toHaveAttribute('aria-checked', 'true');
});

test('the Tools widget shows an error rate column', async ({ page }) => {
  await open(page);
  await expect(page.locator('[data-widget="tools"]')).toContainText('Error rate');
});

test('data sets: create, list, point a widget at it, rename, delete, survive reload', async ({ page }) => {
  await open(page);
  await edit(page);
  await page.getByRole('button', { name: 'Data sets', exact: true }).click();
  const dlg = page.locator('dialog.ds-dialog');
  await dlg.getByRole('button', { name: 'New data set' }).click();
  await dlg.getByRole('textbox', { name: 'Name' }).fill('E2E window');
  await dlg.getByLabel('Time frame').selectOption('custom');
  await dlg.getByLabel('From', { exact: true }).fill(localDay(10));
  await dlg.getByLabel('To', { exact: true }).fill(localDay(0));
  await dlg.getByRole('button', { name: 'Save data set' }).click();
  await expect(page.locator('.ds-list')).toContainText('E2E window');
  await dlg.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('combobox', { name: 'By model data' }).selectOption({ label: 'E2E window' });
  await expect(page.locator('[data-widget="models"]')).toContainText('E2E window');
  await page.getByRole('button', { name: 'Done' }).last().click();
  await page.reload();
  await expect(page.locator('[data-widget="models"]')).toContainText('E2E window');
  await edit(page);
  await page.getByRole('button', { name: 'Data sets', exact: true }).click();
  const dlg2 = page.locator('dialog.ds-dialog');
  await dlg2.getByRole('button', { name: 'Edit E2E window' }).click();
  await dlg2.getByRole('textbox', { name: 'Name' }).fill('E2E renamed');
  await dlg2.getByRole('button', { name: 'Save data set' }).click();
  await expect(page.locator('.ds-list')).toContainText('E2E renamed');
  await dlg2.getByRole('button', { name: 'Delete E2E renamed' }).click();
  await expect(page.locator('.ds-empty')).toContainText('No data sets yet');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('[data-widget="models"]')).not.toContainText('E2E');
  await expect(page.locator('[data-widget="models"]')).toContainText('By model');
});

test('chart builder: add a bar chart that survives reload, then a single number and a donut by project', async ({ page }) => {
  await open(page);
  await edit(page);
  const add = async (title, metric, by, type) => {
    await page.getByRole('button', { name: 'Add chart' }).click();
    const dlg = page.getByRole('dialog', { name: 'Add chart' });
    await dlg.getByLabel('Metric').selectOption(metric);
    await dlg.getByLabel('Breakdown').selectOption(by);
    await dlg.getByRole('radio', { name: type, exact: true }).click();
    await dlg.getByLabel('Title').fill(title);
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('[data-widget^="chart:"]').filter({ hasText: title })).toHaveCount(1);
  };
  await add('E2E tokens per day', 'tokens', 'day', 'Bars');
  await page.getByRole('button', { name: 'Done' }).last().click();
  await page.reload();
  await expect(page.locator('[data-widget^="chart:"]').filter({ hasText: 'E2E tokens per day' })).toHaveCount(1);
  await edit(page);
  await add('E2E total chats', 'chats', 'none', 'Single number');
  await add('E2E tokens by project', 'tokens', 'project', 'Donut');
  await expect(page.locator('[data-widget^="chart:"]')).toHaveCount(3);
});

test('the facts route feeds Where your time went and shows subscription for Codex cost', async ({ page }) => {
  // Rows take the name of the Canopy project whose folder holds the chat, so seed one project per mocked folder.
  const put = await fetch(`${base}/api/projects`, { method: 'PUT', body: JSON.stringify({ id: localName(), name: 'Canopy', folder: vault, color: 'green' }) });
  expect(put.ok).toBe(true);
  const post = await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Library Nook', host: localName(), folder: notes, color: 'purple' }) });
  expect(post.ok).toBe(true);
  await page.route('**/api/usage/facts', (route) => route.fulfill({ json: factsJson() }));
  await open(page);
  await page.getByRole('radio', { name: '7 days' }).click();
  await expect(page.locator('[data-widget="timeByProject"]')).toContainText('Canopy');
  await expect(page.locator('[data-widget="timeByProject"]')).toContainText('chat time');
  await pickLayout(page, 'Cost');
  await expect(page.locator('[data-widget="costByProject"]')).toContainText('Canopy');
  await expect(page.locator('[data-widget="costByProject"]')).toContainText('subscription');
});

test('without the facts route the dashboard still shows numbers from /api/usage', async ({ page }) => {
  await page.route('**/api/usage/facts', (route) => route.fulfill({ status: 404, json: { error: 'not found' } }));
  await open(page);
  await expect(page.locator('[data-widget="models"]')).toContainText('Sonnet 5.5');
  await expect(page.locator('[data-widget="usageGraph"]')).toContainText('7 active days');
});

// Last: it points the usage scan at an empty folder for the rest of the run.
test('a machine with no agent history says so', async ({ page }) => {
  const empty = fs.mkdtempSync(path.join(dir, 'empty-'));
  process.env.CLAUDE_PROJECTS = empty;
  process.env.CODEX_SESSIONS = empty;
  process.env.CANOPY_USAGE_CACHE = path.join(empty, 'cache.json');
  await page.goto(`${base}/?view=dashboard`);
  await pickLayout(page, 'Overview');
  await expect(page.locator('[data-widget="usageGraph"]')).toContainText('No agent history on this computer yet', { timeout: 15_000 });
  await expect(page.locator('[data-widget="models"]')).toContainText('No agent history on this computer yet');
});
