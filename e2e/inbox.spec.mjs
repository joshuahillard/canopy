// Inbox page end to end with mocked connector data. Run from the repo root after `cd web && node build.mjs`:
//   web/node_modules/.bin/playwright test e2e/inbox.spec.mjs --reporter=line
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

let dir, server, base;
test.use({ viewport: { width: 1712, height: 1000 }, colorScheme: 'dark' });

const status = { installed: true, signedIn: true, detail: 'Signed in', pending: false, error: null, prompt: null };
const connector = (id, name) => ({ id, name, icon: id, group: 'Tools', auth: 'token', fields: [], actions: [], multiAccount: false, status, accounts: [{ id, name, default: true, status }] });
const at = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const GITHUB_ITEMS = [
  { provider: 'github', kind: 'pr', id: 'https://github.com/demo/app/pull/12', number: 12, title: 'Add retry to the sync worker', url: 'https://github.com/demo/app/pull/12', state: 'open', updatedAt: at(5), labels: [{ name: 'bug', color: 'd73a4a' }], assignees: [{ login: 'ana' }], draft: false, repo: 'demo/app', author: 'bo' },
  { provider: 'github', kind: 'issue', id: 'https://github.com/demo/app/issues/9', number: 9, title: 'Docs list the wrong port', url: 'https://github.com/demo/app/issues/9', state: 'open', updatedAt: at(90), labels: [], assignees: [], draft: false, repo: 'demo/app', author: 'ana' },
];
const LINEAR_ITEMS = [
  { provider: 'linear', kind: 'linear', id: 'lin-1', identifier: 'DEMO-7', number: 7, title: 'Plan the beta rollout', url: 'https://linear.app/demo/issue/DEMO-7', state: 'In Progress', stateType: 'started', updatedAt: at(12), labels: [{ name: 'planning', color: '5e6ad2' }], assignees: [], draft: false, repo: 'Demo', teamId: 't1', teamName: 'Demo', author: 'Ana B' },
  { provider: 'linear', kind: 'linear', id: 'lin-2', identifier: 'DEMO-8', number: 8, title: 'Tidy the release checklist', url: 'https://linear.app/demo/issue/DEMO-8', state: 'Todo', stateType: 'unstarted', updatedAt: at(240), labels: [], assignees: [], draft: false, repo: 'Demo', teamId: 't1', teamName: 'Demo', author: 'Bo C' },
];
const DETAILS = {
  body: 'The worker drops jobs when the network blips.\n\n- retry three times\n- log each attempt',
  author: 'bo',
  comments: [{ id: 'c1', author: 'ana', body: 'Looks right to me.', createdAt: at(30), url: '', replies: [{ id: 'c2', author: 'bo', body: 'Thanks.', createdAt: at(20), url: '', replies: [] }] }],
};

/** Mocks the connector list, item and detail actions and the seen state. Exported so screenshot scripts can reuse it. */
export async function mockInbox(page, posted = []) {
  await page.route('**/api/connectors', (r) => r.fulfill({ json: [connector('github', 'GitHub'), connector('linear', 'Linear')] }));
  await page.route('**/api/connectors/inbox-seen', (r) => r.fulfill({ json: { seeded: true, items: {}, hiddenLinearTeams: [], hiddenLinearProjects: [] } }));
  await page.route('**/api/connectors/*/actions/*', async (r) => {
    const [, provider, action] = new URL(r.request().url()).pathname.match(/connectors\/([^/]+)\/actions\/([^/]+)/);
    const body = r.request().postDataJSON?.() ?? {};
    if (action === 'items') return r.fulfill({ json: { items: GITHUB_ITEMS } });
    if (action === 'issues') return r.fulfill({ json: { issues: LINEAR_ITEMS } });
    if (action === 'teams') return r.fulfill({ json: { teams: [{ id: 't1', key: 'DEMO', name: 'Demo' }] } });
    if (action === 'details') return r.fulfill({ json: DETAILS });
    if (action === 'comment') { posted.push({ provider, ...body }); return r.fulfill({ json: { url: 'https://example.test/c' } }); }
    return r.fulfill({ status: 404, json: { error: `unmocked ${provider}/${action}` } });
  });
}

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-inbox-'));
  process.env.CANOPY_CONFIG = path.join(dir, 'canopy.json');
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => {
  server.closeClients();
  const closed = new Promise((r) => server.close(r));
  server.closeAllConnections();
  await closed;
  delete process.env.CANOPY_CONFIG;
  fs.rmSync(dir, { recursive: true, force: true });
});

test('GitHub tab lists items and shows the selected one with its comments', async ({ page }) => {
  await mockInbox(page);
  await page.goto(`${base}/?view=inbox&tab=github`);
  await expect(page.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Add retry to the sync worker/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Docs list the wrong port/ })).toBeVisible();
  const detail = page.getByRole('article');
  await expect(detail.getByRole('heading', { name: 'Add retry to the sync worker' })).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Send to agent' })).toBeVisible();
  await expect(detail.getByRole('link', { name: /Open in GitHub/ })).toBeVisible();
  await expect(detail.getByText('2 comments')).toBeVisible();
  await page.getByRole('button', { name: /Docs list the wrong port/ }).click();
  await expect(detail.getByRole('heading', { name: 'Docs list the wrong port' })).toBeVisible();
});

test('Linear tab lists issues, filters by search and posts a reply', async ({ page }) => {
  const posted = [];
  await mockInbox(page, posted);
  await page.goto(`${base}/?view=inbox&tab=linear`);
  await expect(page.getByRole('button', { name: /Plan the beta rollout/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Tidy the release checklist/ })).toBeVisible();
  const detail = page.getByRole('article');
  await expect(detail.getByRole('link', { name: /Open in Linear/ })).toBeVisible();
  await page.getByLabel('Filter inbox').fill('checklist');
  await expect(page.getByRole('button', { name: /Plan the beta rollout/ })).toHaveCount(0);
  await page.getByLabel('Filter inbox').fill('');
  await detail.getByLabel('Write a reply').fill('On it.');
  await detail.getByRole('button', { name: 'Reply', exact: true }).last().click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toMatchObject({ provider: 'linear', issueId: 'lin-1', body: 'On it.' });
});

test('a Linear comment draft is approved, edited or dropped from the Inbox, and only a click posts it', async ({ page }) => {
  const posted = [];
  const calls = [];
  const draft = (id, key, body) => ({ provider: 'linear', kind: 'draft', id, identifier: key, number: 0, title: 'Plan the beta rollout', url: '', state: 'Draft', updatedAt: at(2), labels: [], assignees: [], draft: true, repo: '', sessionId: 's1', reason: 'Commit made', body, basis: '' });
  let items = [draft('d1', 'DEMO-7', 'Status 12/19. Rollout plan committed.'), draft('d2', 'DEMO-8', 'Checklist tidied.')];
  await mockInbox(page, posted);
  await page.route('**/api/linear-drafts**', async (r) => {
    const req = r.request();
    const id = new URL(req.url()).pathname.split('/')[3];
    if (req.method() === 'GET') return r.fulfill({ json: { drafts: [], items } });
    calls.push(`${req.method()} ${new URL(req.url()).pathname}`);
    if (req.method() === 'PATCH') { items = items.map((i) => (i.id === id ? { ...i, body: req.postDataJSON().body } : i)); return r.fulfill({ json: {} }); }
    if (req.method() === 'DELETE') { items = items.filter((i) => i.id !== id); return r.fulfill({ json: {} }); }
    items = items.filter((i) => i.id !== id);
    return r.fulfill({ json: { url: 'https://example.test/c1', draft: {} } });
  });
  await page.goto(`${base}/?view=inbox&tab=linear`);
  const pane = page.getByRole('article');
  await expect(pane.getByRole('heading', { name: 'Draft for DEMO-7' })).toBeVisible();
  await expect(page.getByText('Commit made').first()).toBeVisible();
  expect(calls).toEqual([]);
  await pane.getByLabel('Comment').fill('Edited note.');
  await pane.getByRole('button', { name: 'Save edit' }).click();
  await expect.poll(() => calls).toContain('PATCH /api/linear-drafts/d1');
  await pane.getByRole('button', { name: 'Approve and post' }).click();
  await expect(pane.getByRole('link', { name: 'Open the comment' })).toHaveAttribute('href', 'https://example.test/c1');
  expect(calls).toContain('POST /api/linear-drafts/d1/post');
  await page.getByRole('button', { name: /Draft for DEMO-8/ }).click();
  await pane.getByRole('button', { name: 'Drop' }).click();
  await expect.poll(() => calls).toContain('DELETE /api/linear-drafts/d2');
  await expect(page.getByRole('button', { name: /Draft for DEMO-8/ })).toHaveCount(0);
});

test('tabs switch and Add connector opens Settings > Inbox', async ({ page }) => {
  await mockInbox(page);
  await page.goto(`${base}/?view=inbox&tab=github`);
  await page.getByRole('radio', { name: 'Linear' }).click();
  await expect(page.getByRole('button', { name: /Plan the beta rollout/ })).toBeVisible();
  const opened = page.evaluate(() => new Promise((res) => window.addEventListener('canopy:open-settings', (e) => res(e.detail), { once: true })));
  await page.getByRole('button', { name: 'Add connector' }).click();
  expect(await opened).toBe('inbox');
});

test('a Granola note with no list link gets Open in Granola from its details', async ({ page }) => {
  const granola = { ...connector('granola', 'Granola'), inbox: { action: 'inbox', label: 'Notes' }, details: 'details' };
  const note = { provider: 'granola', kind: 'granola', id: 'not_1', number: 0, title: 'Weekly sync', url: '', state: 'open', updatedAt: at(30), labels: [], assignees: [], draft: false, repo: 'Granola', author: 'Ana B' };
  await page.route('**/api/connectors', (r) => r.fulfill({ json: [connector('github', 'GitHub'), connector('linear', 'Linear'), granola] }));
  await page.route('**/api/connectors/inbox-seen', (r) => r.fulfill({ json: { seeded: true, items: {}, hiddenLinearTeams: [], hiddenLinearProjects: [] } }));
  await page.route('**/api/connectors/granola/actions/*', (r) => r.fulfill({ json: r.request().url().endsWith('/inbox')
    ? { items: [note] } : { body: '## Summary\n\nWe agreed the plan.', author: 'Ana B', comments: [], url: 'https://notes.granola.ai/d/abc' } }));
  await page.goto(`${base}/?view=inbox&tab=granola`);
  const detail = page.getByRole('article');
  await expect(detail.getByRole('heading', { name: 'Weekly sync' })).toBeVisible();
  await expect(detail.getByRole('link', { name: /Open in Granola/ })).toHaveAttribute('href', 'https://notes.granola.ai/d/abc');
  for (const name of ['GitHub', 'Linear', 'Granola']) await expect(page.getByRole('radio', { name }).locator('svg')).toHaveCount(1);
});

test('a connector with no settings says how to connect and offers Settings, never a Sign in that fails', async ({ page }) => {
  const off = { installed: true, signedIn: false, configured: false, detail: "Ask your admin for Canopy's Zendesk settings.", pending: false, error: null, prompt: null };
  const zendesk = { ...connector('zendesk', 'Zendesk'), status: off, accounts: [{ id: 'zendesk', name: 'Zendesk', default: true, status: off }], inbox: { action: 'inbox', label: 'Tickets' } };
  await page.route('**/api/connectors', (r) => r.fulfill({ json: [connector('github', 'GitHub'), connector('linear', 'Linear'), zendesk] }));
  await page.route('**/api/connectors/inbox-seen', (r) => r.fulfill({ json: { seeded: true, items: {}, hiddenLinearTeams: [], hiddenLinearProjects: [] } }));
  await page.goto(`${base}/?view=inbox&tab=zendesk`);
  await expect(page.getByText("Ask your admin for Canopy's Zendesk settings.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in to Zendesk' })).toHaveCount(0);
  const opened = page.evaluate(() => new Promise((res) => window.addEventListener('canopy:open-settings', (e) => res(e.detail), { once: true })));
  await page.getByRole('button', { name: 'Open Settings' }).click();
  expect(await opened).toBe('inbox');
});

test('Google shows today\'s meetings beside the mail, and the calendar switches layout', async ({ page }) => {
  const google = { ...connector('google', 'Google'), inbox: { action: 'inbox', label: 'Mail and meetings' }, details: 'details' };
  const item = (id, title, extra) => ({ provider: 'google', kind: 'google', id, number: 0, title, url: '', state: 'open', updatedAt: at(5), labels: [], assignees: [], draft: false, author: 'Ana B', ...extra });
  const later = (m) => new Date(Date.now() + m * 60_000).toISOString();
  const items = [
    item('t:1', 'Renewal paperwork', { repo: 'Gmail', mail: { from: 'Ana B', snippet: 'Can you confirm the start date?', messages: 3, unread: true } }),
    item('e:1', 'Customer call', { repo: 'Calendar', meeting: { start: later(60), end: later(90), allDay: false, attendees: ['Ana B', 'Bo C'], location: 'Room 4', joinUrl: 'https://meet.example/x' } }),
  ];
  await page.route('**/api/connectors', (r) => r.fulfill({ json: [connector('github', 'GitHub'), connector('linear', 'Linear'), google] }));
  await page.route('**/api/connectors/inbox-seen', (r) => r.fulfill({ json: { seeded: true, items: {}, hiddenLinearTeams: [], hiddenLinearProjects: [] } }));
  await page.route('**/api/connectors/google/actions/*', (r) => r.fulfill({ json: r.request().url().endsWith('/inbox') ? { items } : { body: 'Hi', author: 'Ana B', comments: [] } }));
  await page.goto(`${base}/?view=inbox&tab=google`);
  await expect(page.getByRole('heading', { name: 'Mail' })).toBeVisible();
  await expect(page.getByText('Can you confirm the start date?')).toBeVisible();
  await expect(page.getByLabel('3 messages')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Join' })).toHaveAttribute('href', 'https://meet.example/x');
  await page.getByRole('radio', { name: 'Timeline' }).click();
  await expect(page.getByRole('link', { name: 'Join' })).toHaveCount(0);
  await page.getByRole('button', { name: /Customer call/ }).click();
  await expect(page.getByRole('article').getByRole('heading', { name: 'Customer call' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Timeline' })).toBeChecked();
});
