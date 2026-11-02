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
import AxeBuilder from '../web/node_modules/@axe-core/playwright/dist/index.mjs';

let dir, server, base;
test.describe.configure({ mode: 'serial' });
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
  const claude = path.join(dir, 'claude', 'C--work-demo');
  fs.mkdirSync(claude, { recursive: true });
  fs.mkdirSync(path.join(dir, 'codex'), { recursive: true });
  fs.writeFileSync(path.join(claude, 'dash-e2e-1.jsonl'), transcript('C:/work/demo', [1, 2, 3, 9, 40]));
  fs.writeFileSync(path.join(claude, 'dash-e2e-2.jsonl'), transcript('C:/work/other', [1, 5]));
  // One expensive day, so the Typical days scale has a spike to cut.
  fs.writeFileSync(path.join(claude, 'dash-e2e-3.jsonl'), transcript('C:/work/spike', [4], 400));
  process.env.CLAUDE_PROJECTS = path.join(dir, 'claude');
  process.env.CODEX_SESSIONS = path.join(dir, 'codex');
  process.env.AGENT_WATCH_USAGE_CACHE = path.join(dir, 'usage-cache.json');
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
  fs.rmSync(dir, { recursive: true, force: true });
});

// Most tests need every widget, so they use the Everything layout; Overview is the lean default.
const pickLayout = async (page, name) => {
  await page.getByRole('button', { name: /^Layout/ }).first().click();
  await page.getByRole('menuitemradio', { name }).click();
};
const edit = async (page) => {
  await page.getByRole('button', { name: 'Layout and edit' }).click();
  await page.getByRole('menuitem', { name: 'Edit dashboard' }).click();
};
const open = async (page, layout = 'Everything') => {
  await page.goto(`${base}/?view=home`);
  await pickLayout(page, layout);
  await expect(page.locator('[data-widget="usageGraph"] .dg-bg-cell').first()).toBeVisible();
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
  await open(page);
  const seven = page.getByRole('radio', { name: '7 days' });
  await seven.click();
  await expect(seven).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-widget="models"]')).toContainText('By model, 7 days');
  await expect(page.locator('[data-widget="costToday"]')).toContainText('Estimated cost, 7 days');
  await edit(page);
  await page.getByRole('combobox', { name: 'By model time range' }).selectOption('days90');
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
  await open(page);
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
  await open(page);
  await expect(page.locator('[data-widget="costByDay"]')).toContainText('This chart could not load.');
  await expect(page.locator('[data-widget="usageGraph"] .dg-bg-cell').first()).toBeVisible();
});

test('a daily budget draws on the cost chart and the month tile', async ({ page }) => {
  await open(page);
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
  await expect(page.locator('[data-widget="repoGraphs"] .dg-repo-list .dg-bg-svg, [data-widget="repoGraphs"] .hm-empty').first()).toBeVisible({ timeout: 15_000 });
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

test('dashboard and edit mode have no serious or critical axe violations', async ({ page }) => {
  await open(page);
  const scan = async () => (await new AxeBuilder({ page }).include('.hm-page').analyze()).violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`);
  expect(await scan()).toEqual([]);
  await edit(page);
  expect(await scan()).toEqual([]);
});

test.describe('light theme', () => {
  test.use({ colorScheme: 'light' });
  test('dashboard has no serious or critical axe violations in light', async ({ page }) => {
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const bad = (await new AxeBuilder({ page }).include('.hm-page').analyze()).violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`);
    expect(bad).toEqual([]);
  });
});

test('a machine with no agent history says so', async ({ page }) => {
  const empty = fs.mkdtempSync(path.join(dir, 'empty-'));
  process.env.CLAUDE_PROJECTS = empty;
  process.env.CODEX_SESSIONS = empty;
  process.env.AGENT_WATCH_USAGE_CACHE = path.join(empty, 'cache.json');
  await page.goto(`${base}/?view=home`);
  await pickLayout(page, 'Everything');
  await expect(page.locator('[data-widget="usageGraph"]')).toContainText('No agent history on this computer yet', { timeout: 15_000 });
  await expect(page.locator('[data-widget="models"]')).toContainText('No agent history on this computer yet');
});
