// Synthetic notifications for the hub screenshots and UI tests. No real names, channels or work data.
const ago = (m) => new Date(Date.now() - m * 60_000).toISOString();
const open = { id: 'open', label: 'Open' }, snooze = { id: 'snooze', label: 'Snooze' }, done = { id: 'done', label: 'Done' };
const item = (o) => ({ sourceId: o.dedupeKey, sources: [o.source], body: '', link: '', expiresAt: null, read: false, count: 1, actions: [open, snooze, done], ...o });

export const NOTIFY_ITEMS = [
  item({ dedupeKey: 'job:nightly-sync', source: 'systems', urgency: 'now', title: 'Nightly sync failed twice', body: 'Exit code 1 at 06:30 and 07:00. Last line: connection reset by peer.', createdAt: ago(4), actions: [{ id: 'rerun', label: 'Rerun job' }, { id: 'fix', label: 'Fix with agent' }, open, snooze, done] }),
  item({ dedupeKey: 'https://chat.example.test/t/481', source: 'slack', sources: ['slack', 'linear'], urgency: 'now', title: 'Ana asked you in a thread: can the beta ship Friday?', body: 'Ana: can the beta ship Friday, or does the checklist push it to Monday?', link: 'https://chat.example.test/t/481', createdAt: ago(9), count: 2, actions: [open, { id: 'draft', label: 'Draft reply', approval: true }, snooze, done] }),
  item({ dedupeKey: 'cal:standup', source: 'calendar', urgency: 'now', title: 'Standup starts in 8 minutes', body: 'Video call, 6 people.', link: 'https://meet.example.test/standup', createdAt: ago(2), actions: [{ id: 'open', label: 'Join' }, snooze, done] }),
  item({ dedupeKey: 'https://linear.app/demo/issue/DEMO-7', source: 'linear', urgency: 'today', title: 'DEMO-7 Plan the beta rollout moved to In Review', body: 'Bo moved it and asked for your review.', link: 'https://linear.app/demo/issue/DEMO-7', createdAt: ago(40) }),
  item({ dedupeKey: 'https://github.com/demo/app/pull/12', source: 'github', urgency: 'today', title: 'Review requested: Add retry to the sync worker', body: 'demo/app #12, 3 files changed.', link: 'https://github.com/demo/app/pull/12', createdAt: ago(55) }),
  item({ dedupeKey: 'mail:thread-77', source: 'gmail', urgency: 'today', title: 'Bo Chen: Contract draft for review', body: 'Attached is the second draft. Can you look before Thursday?', link: 'https://mail.example.test/t/77', createdAt: ago(95), actions: [open, { id: 'draft', label: 'Draft reply', approval: true }, snooze, done] }),
  item({ dedupeKey: 'task:a1b2', source: 'clickup', urgency: 'today', title: 'You were assigned: Refresh the onboarding checklist', body: 'Due tomorrow.', link: 'https://tasks.example.test/t/a1b2', createdAt: ago(130) }),
  item({ dedupeKey: 'auto:weekly-notes', source: 'canopy', urgency: 'today', title: 'Automation "Weekly notes" failed', body: 'Automation login expired. Sign in under Settings, Connections.', createdAt: ago(170), actions: [{ id: 'rerun', label: 'Run again' }, { id: 'fix', label: 'Fix with agent' }, open, snooze, done] }),
  item({ dedupeKey: 'graph:acme', source: 'workgraph', urgency: 'fyi', title: 'No activity on Project Atlas for 9 days', body: 'Last shipped work 9 days ago.', createdAt: ago(300), read: true }),
  item({ dedupeKey: 'usage:daily', source: 'script', urgency: 'fyi', title: 'Claude usage at 62 percent of the weekly limit', body: 'Usage readout for today.', createdAt: ago(420), read: true }),
  item({ dedupeKey: 'guard:receipts', source: 'script', urgency: 'fyi', title: 'Work memory guard: 3 receipts written', body: 'All checks passed.', createdAt: ago(600), read: true }),
  item({ dedupeKey: 'lake:fresh', source: 'systems', urgency: 'fyi', title: 'Data refresh finished, all sources fresh', createdAt: ago(720), read: true }),
];

const counts = { now: 0, today: 0, fyi: 0 };
for (const i of NOTIFY_ITEMS) counts[i.urgency]++;
export const NOTIFY_LIST = { items: NOTIFY_ITEMS, counts, snoozed: 2 };

/** Serves the synthetic list on GET /api/notify and records state posts. */
export async function mockNotify(page, posted = [], list = NOTIFY_LIST) {
  await page.route('**/api/notify/state', (r) => { posted.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }); });
  await page.route('**/api/notify', (r) => r.fulfill({ json: list }));
}

/** Cloud agent items as the server builds them: two approvals, one gap, one FYI. The badge must equal the first three. */
export const CLOUD_ITEMS = [
  item({ dedupeKey: 'cloud:need:b1', source: 'cloud', urgency: 'now', title: 'Board hygiene audit: Approval batch 1: move 5 cards to Done', body: 'Approval waiting on Board hygiene audit', link: 'obsidian://open?path=%2Ftmp%2Fvault%2Freport.md', createdAt: ago(20), actions: [{ id: 'open', label: 'Open report' }, snooze] }),
  item({ dedupeKey: 'cloud:need:r1', source: 'cloud', urgency: 'now', title: 'EOW release notes: Send the notes to the Doc as drafted', body: 'Decision waiting on EOW release notes', link: 'obsidian://open?path=%2Ftmp%2Fvault%2Fnotes.md', createdAt: ago(30), actions: [{ id: 'open', label: 'Open report' }, snooze] }),
  item({ dedupeKey: 'cloud:source:source:codex', source: 'cloud', urgency: 'today', title: 'Codex cloud tasks is not readable', body: 'Codex sign-in refresh failed. Needs a sign-in, key or permission from you.', createdAt: ago(50), actions: [snooze] }),
  item({ dedupeKey: 'usage:daily', source: 'script', urgency: 'fyi', title: 'Usage at 62 percent', createdAt: ago(300), read: true }),
];
export const CLOUD_LIST = { items: CLOUD_ITEMS, counts: { now: 2, today: 1, fyi: 1 }, snoozed: 0 };
