// Inbox mocks shared by inbox.spec.mjs and notify-shots.spec.mjs (Playwright refuses spec-to-spec imports).
export const status = { installed: true, signedIn: true, detail: 'Signed in', pending: false, error: null, prompt: null };
export const connector = (id, name) => ({ id, name, icon: id, group: 'Tools', auth: 'token', fields: [], actions: [], multiAccount: false, status, accounts: [{ id, name, default: true, status }] });
export const at = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
export const GITHUB_ITEMS = [
  { provider: 'github', kind: 'pr', id: 'https://github.com/demo/app/pull/12', number: 12, title: 'Add retry to the sync worker', url: 'https://github.com/demo/app/pull/12', state: 'open', updatedAt: at(5), labels: [{ name: 'bug', color: 'd73a4a' }], assignees: [{ login: 'ana' }], draft: false, repo: 'demo/app', author: 'bo' },
  { provider: 'github', kind: 'issue', id: 'https://github.com/demo/app/issues/9', number: 9, title: 'Docs list the wrong port', url: 'https://github.com/demo/app/issues/9', state: 'open', updatedAt: at(90), labels: [], assignees: [], draft: false, repo: 'demo/app', author: 'ana' },
];
export const LINEAR_ITEMS = [
  { provider: 'linear', kind: 'linear', id: 'lin-1', identifier: 'DEMO-7', number: 7, title: 'Plan the beta rollout', url: 'https://linear.app/demo/issue/DEMO-7', state: 'In Progress', stateType: 'started', updatedAt: at(12), labels: [{ name: 'planning', color: '5e6ad2' }], assignees: [], draft: false, repo: 'Demo', teamId: 't1', teamName: 'Demo', author: 'Ana B' },
  { provider: 'linear', kind: 'linear', id: 'lin-2', identifier: 'DEMO-8', number: 8, title: 'Tidy the release checklist', url: 'https://linear.app/demo/issue/DEMO-8', state: 'Todo', stateType: 'unstarted', updatedAt: at(240), labels: [], assignees: [], draft: false, repo: 'Demo', teamId: 't1', teamName: 'Demo', author: 'Bo C' },
];
export const DETAILS = {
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
