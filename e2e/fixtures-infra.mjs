// Synthetic /api/infra payload for e2e/infra.spec.mjs. Invented names only: nothing here comes from a real machine.
const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000;

const runs = (now, every, n, statuses = {}) => Array.from({ length: n }, (_, i) => ({
  at: now - (i + 1) * every, status: statuses[i] ?? 'ok', ...(statuses[i] === 'failed' ? { note: 'Exit 1' } : {}),
}));

export function infraFixture(now = Date.now()) {
  const names = ['backup', 'sync-notes', 'rotate-logs', 'index-docs', 'fetch-feeds', 'build-digest', 'prune-cache', 'mirror-repos', 'check-disk', 'export-report', 'refresh-tokens', 'archive-mail'];
  const job = (id, name, over = {}) => ({
    id: `job:${id}`, kind: 'job', name, source: 'launchd', status: 'ok', red: false, detail: 'Finished with exit 0.',
    lastRunAt: now - 2 * HOUR, cadence: 'every 4 h', link: null, runs: runs(now - 2 * HOUR + 4 * HOUR, 4 * HOUR, 14), ...over,
  });
  const jobs = [
    ...names.map((n, i) => job(n, `com.example.${n}`, { lastRunAt: now - (i + 1) * 20 * MIN, cadence: i % 3 ? 'daily' : 'every 4 h', runs: runs(now - (i + 1) * 20 * MIN + DAY, DAY, 14) })),
    job('backup-failed', 'com.example.backup-failed', {
      status: 'failed', red: true, detail: 'Last exit code 1. See the job log.', lastRunAt: now - 3 * HOUR, cadence: 'daily',
      runs: runs(now - 3 * HOUR + DAY, DAY, 14, { 0: 'failed', 1: 'failed' }), link: 'https://example.com/logs/backup-failed',
    }),
    job('never-run', 'com.example.never-run', { status: 'unknown', detail: 'Never run', lastRunAt: null, cadence: 'weekly', runs: [] }),
    job('long-task', 'com.example.long-task', { status: 'running', detail: 'Running now.', lastRunAt: now - 5 * MIN, cadence: 'every 1 h', runs: runs(now - 5 * MIN + HOUR, HOUR, 14) }),
  ];
  const dash = (id, name, over = {}) => ({
    id: `dash:${id}`, kind: 'dashboard', name, source: 'Vercel', status: 'ok', red: false, detail: 'Newest snapshot: OK.',
    lastRunAt: now - 40 * MIN, cadence: 'hourly', link: 'https://example.com/dashboards/' + id, runs: runs(now - 40 * MIN + HOUR, HOUR, 14), ...over,
  });
  const dashboards = [
    dash('ops', 'Example Ops'), dash('calendar', 'Example Calendar'),
    dash('horizon', 'Example Horizon', { status: 'failed', red: true, detail: 'Snapshot event FAILED at the last run.', runs: runs(now - 40 * MIN + HOUR, HOUR, 14, { 0: 'failed' }) }),
  ];
  const lake = (id, name, status, red, detail) => ({
    id: `lake:${id}`, kind: 'lake', name, source: 'Data lake', status, red, detail,
    lastRunAt: now - 6 * HOUR, cadence: 'every 12 h', link: null, runs: runs(now - 6 * HOUR + 12 * HOUR, 12 * HOUR, 9),
  });
  const data = [
    lake('tickets', 'tickets', 'ok', false, 'Healthy.'), lake('meetings', 'meetings', 'ok', false, 'Healthy.'),
    lake('projects', 'projects', 'late', false, 'Partial: two of five sources reported.'),
    {
      id: 'dataset:warehouse', kind: 'dataset', name: 'warehouse snapshots', source: 'Dataset', status: 'not-connected', red: false, detail: 'Not connected',
      fix: 'security add-generic-password -U -s example -a dataset-url -w', lastRunAt: null, cadence: null, link: null, runs: [],
    },
  ];
  const cloud = [
    { id: 'cloud:digest', kind: 'cloud', name: 'Morning digest', source: 'Cloud routine', status: 'ok', red: false, detail: 'Pushed a commit.', lastRunAt: now - 5 * HOUR, cadence: 'weekdays', link: 'https://example.com/runs/digest', runs: runs(now - 5 * HOUR + DAY, DAY, 10) },
    { id: 'cloud:audit', kind: 'cloud', name: 'Weekly audit', source: 'Cloud routine', status: 'ok', red: false, detail: 'Pushed a commit.', lastRunAt: now - 2 * DAY, cadence: 'weekly', link: null, runs: runs(now - 2 * DAY + 7 * DAY, 7 * DAY, 4) },
    { id: 'gap:routines', kind: 'gap', name: 'claude.ai routines', source: 'Cloud routine', status: 'unknown', red: false, detail: 'No local read path; routines that push no commits do not show here.', lastRunAt: null, cadence: null, link: null, runs: [] },
  ];
  const workMemory = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(now - (29 - i) * DAY);
    const total = 20 + ((i * 37) % 90);
    return { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, total, commits: Math.floor(total / 6), sessions: Math.floor(total / 4), byRepo: { 'example-app': total }, bySource: { session: total } };
  });
  return { generatedAt: now, cards: [...jobs, ...dashboards, ...data, ...cloud], sources: [{ source: 'launchd', ok: true }, { source: 'dashboards', ok: true }], workMemory };
}
