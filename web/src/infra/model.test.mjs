import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export * from './model.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'browser',
});
const M = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const { readFilters, srcOf, srcLabel, SRC_LABEL, bucketOf, filterCards, statusCounts, srcCounts, groupBySource, moveSel, relatedNotes, infraCardFor } = M;

const c = (id, kind, name, status, over = {}) => ({ id, kind, name, source: kind, status, red: false, detail: '', lastRunAt: null, cadence: null, link: null, runs: [], ...over });
const cards = [
  c('job:a', 'job', 'board-notify', 'failed', { red: true, source: 'launchd' }),
  c('job:b', 'job', 'agent-rules-sync', 'ok', { source: 'launchd' }),
  c('job:c', 'job', 'autocommit', 'late', { source: 'launchd' }),
  c('dashboard:d', 'dashboard', 'FDE Dashboard', 'running', { source: 'vercel' }),
  c('lake:e', 'lake', 'Linear', 'ok', { source: 'data lake', detail: 'fresh' }),
  c('dataset:f', 'dataset', 'tickets', 'not-connected', { source: 'postgres' }),
  c('cloud:g', 'cloud', 'nightly', 'ok', { source: 'github' }),
  c('gap:claude-routines', 'gap', 'claude.ai routines', 'unknown', { source: 'claude.ai' }),
];
const F = (o = {}) => ({ status: 'all', src: null, q: '', ...o });

test('readFilters', () => {
  assert.deepEqual(readFilters(new URLSearchParams('status=attention&src=lake&q=abc')), { status: 'attention', src: 'lake', q: 'abc' });
  assert.deepEqual(readFilters(new URLSearchParams('status=bogus&src=x')), F());
});

test('srcOf and labels', () => {
  assert.deepEqual(cards.map(srcOf), ['launchd', 'launchd', 'launchd', 'vercel', 'lake', 'dataset', 'cloud', 'cloud']);
  assert.equal(SRC_LABEL.lake, 'data lake');
  assert.equal(SRC_LABEL.cloud, 'cloud agent');
});

test('bucketOf', () => {
  assert.deepEqual(cards.map(bucketOf), ['attention', 'ok', 'attention', 'running', 'ok', 'other', 'ok', 'other']);
});

test('filterCards applies status, src and q', () => {
  assert.deepEqual(filterCards(cards, F({ status: 'attention' })).map((x) => x.id), ['job:a', 'job:c']);
  assert.deepEqual(filterCards(cards, F({ src: 'launchd', status: 'ok' })).map((x) => x.id), ['job:b']);
  assert.deepEqual(filterCards(cards, F({ q: ' FRESH ' })).map((x) => x.id), ['lake:e']);
  assert.equal(filterCards(cards, F()).length, 8);
});

test('counts cross-filter', () => {
  assert.deepEqual(statusCounts(cards, F({ status: 'ok' })), { all: 8, attention: 2, running: 1, ok: 3, other: 2 });
  assert.deepEqual(statusCounts(cards, F({ src: 'launchd' })), { all: 3, attention: 2, running: 0, ok: 1, other: 0 });
  assert.deepEqual(srcCounts(cards, F({ status: 'attention' })), { launchd: 2, vercel: 0, lake: 0, dataset: 0, cloud: 0 });
  assert.equal(srcCounts(cards, F({ src: 'lake' })).launchd, 3);
});

test('groups drop empty groups and keep order', () => {
  assert.deepEqual(groupBySource(cards).map((g) => [g.key, g.cards.length]), [['launchd', 3], ['vercel', 1], ['lake', 1], ['dataset', 1], ['cloud', 2]]);
});

test('moveSel clamps and handles no selection', () => {
  const ids = ['a', 'b', 'c'];
  assert.equal(moveSel(ids, 'a', 1), 'b');
  assert.equal(moveSel(ids, 'c', 1), 'c');
  assert.equal(moveSel(ids, 'a', -1), 'a');
  assert.equal(moveSel(ids, null, 1), 'a');
  assert.equal(moveSel(ids, 'zz', 1), 'a');
  assert.equal(moveSel([], 'a', 1), null);
});

test('relatedNotes and infraCardFor', () => {
  const nodes = [
    ['Operations/board-notify runbook.md', 2, 'Runbook'],
    ['10 Hub/Hub.md', 3, 'Board-Notify job'],
    ['10 Hub/Other.md', 3, 'Unrelated'],
  ];
  assert.equal(relatedNotes(cards[0], nodes).length, 2);
  assert.equal(relatedNotes(cards[0], nodes, 1).length, 1);
  assert.deepEqual(relatedNotes(c('x', 'job', 'abc', 'ok'), [['abc.md', 0, 'abc']]), []);
  assert.equal(infraCardFor({ path: 'Operations/Board-Notify.md', title: 'x' }, cards), 'job:a');
  assert.equal(infraCardFor({ path: 'Nope.md', title: 'Nope' }, cards), null);
});

test('snoozed cards bucket as ok and drop out of the attention count', () => {
  const now = Date.now();
  const snoozed = c('job:s', 'job', 'snz', 'failed', { red: true, snoozedUntil: now + 5000 });
  const expired = { ...snoozed, snoozedUntil: now - 1 };
  assert.equal(M.bucketOf(snoozed, now), 'ok');
  assert.equal(M.bucketOf(expired, now), 'attention');
  const all = [...cards, snoozed];
  assert.equal(M.infraAttentionCount(all, now), 2);
  assert.equal(M.infraAttentionCount(all, now), statusCounts(all, F()).attention);
});

test('one number: all is the sum of the chips, other has its own chip, snoozed counts as ok', () => {
  const now = Date.now();
  const snoozed = c('job:s', 'job', 'snz', 'failed', { red: true, snoozedUntil: now + 5000, source: 'launchd' });
  const all = [...cards, snoozed];
  const sc = statusCounts(all, F());
  assert.equal(sc.all, sc.attention + sc.running + sc.ok + sc.other);
  assert.equal(sc.other, 2);
  assert.equal(sc.attention, M.infraAttentionCount(all, now));
  assert.deepEqual(filterCards(all, F({ status: 'other' })).map((x) => x.id), ['dataset:f', 'gap:claude-routines']);
  assert.equal(readFilters(new URLSearchParams('status=other')).status, 'other');
  assert.match(M.subtitle(all, now), new RegExp(`${M.infraAttentionCount(all, now)} need attention$`));
});

test('header kind counts equal the source chips', () => {
  const sub = M.subtitle(cards, 0);
  const rc = srcCounts(cards, F());
  assert.match(sub, new RegExp(`${rc.cloud} cloud agents`));
  assert.match(sub, new RegExp(`${rc.launchd} jobs`));
  assert.match(sub, /1 lake source,/);
});

test('overdue and sinceText', () => {
  const now = 10 * 3600_000;
  assert.equal(M.overdue(c('a', 'job', 'x', 'late', { lastRunAt: 0, cadenceSec: 3600 }), now), 10);
  assert.equal(M.overdue(c('a', 'job', 'x', 'late', { lastRunAt: 0 }), now), null);
  assert.equal(M.overdue(c('a', 'job', 'x', 'late', { cadenceSec: 60 }), now), null);
  const late = c('a', 'job', 'x', 'late', { lastRunAt: 0, cadenceSec: 6 * 3600 + 48 * 60 });
  assert.equal(M.sinceText(late, now), 'Late 3 h 12 m');
  assert.equal(M.sinceText(c('a', 'job', 'x', 'failed', { red: true, lastRunAt: now - 2 * 3600_000 }), now), 'Failed 2 h ago');
  assert.equal(M.sinceText(c('a', 'job', 'x', 'ok'), now), null);
  assert.match(M.sinceText({ ...late, lastRunAt: now - 117 * 3600_000 - late.cadenceSec * 1000 }, now), / d /);
});

test('fixPrompt carries the card, the last 40 log lines and the read-first instruction', () => {
  const lines = Array.from({ length: 50 }, (_, i) => `line${i}`);
  const x = { id: 'job:a', schedule: 'every 15 min', nextRunAt: null, plistPath: '/tmp/x.plist', stdout: { path: 'o', exists: true, lines }, stderr: { path: 'e', exists: false, lines: [] } };
  const p = M.fixPrompt(cards[0], x);
  assert.match(p, /board-notify/);
  assert.match(p, /every 15 min/);
  assert.match(p, /\/tmp\/x\.plist/);
  assert.match(p, /line49/);
  assert.match(p, /line10/);
  assert.doesNotMatch(p, /line9\b/);
  assert.match(p, /propose a fix/);
  assert.match(M.fixPrompt(cards[0], null), /Plist: n\/a/);
  assert.match(M.fixPrompt({ ...cards[0], detail: 'Last exit 1' }, null), /^Last exit: 1$/m);
});

test('srcLabel names the job group Task Scheduler when the jobs come from Windows', () => {
  assert.equal(srcLabel('launchd', cards), 'launchd');
  const win = [c('task:Home Sync', 'job', 'Home Sync', 'ok', { source: 'Task Scheduler' })];
  assert.equal(srcLabel('launchd', win), 'Task Scheduler');
  assert.equal(groupBySource(win)[0].title, 'Task Scheduler');
  assert.equal(srcLabel('vercel', win), SRC_LABEL.vercel);
});

test('cloud fix prompt keeps reader diagnostics separate from run evidence', () => {
  const prompt = M.fixPrompt({ ...cards[0], kind: 'cloud', status: 'unknown', red: false, lastRunAt: null, detail: "Cloud task status unavailable: error: unrecognized subcommand 'cloud'" }, null);
  assert.match(prompt, /^Last exit: unknown$/m);
  assert.match(prompt, /^Last run: unknown$/m);
  assert.match(prompt, /^Diagnostic: Cloud task status unavailable:/m);
  assert.doesNotMatch(prompt, /last run failed|Last run: never/);
});
