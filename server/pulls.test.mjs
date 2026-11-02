import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { getPulls, _resetCache } from './pulls.mjs';

const pr = (repo, number, extra = {}) => ({ repository: { nameWithOwner: repo }, number, title: `t${number}`, state: 'open', isDraft: false, url: `u${number}`, updatedAt: 'x', ...extra });

function fake({ open = [], merged = [], views = {}, repos = [], lists = {}, failViews = [], login = 'joshuahillard' } = {}) {
  const calls = [];
  const runner = async (args) => {
    calls.push(args);
    if (args[0] === 'api') { if (!login) throw new Error('not logged in'); return `${login}\n`; }
    if (args[0] === 'search') return JSON.stringify(args.includes('--merged') ? merged : open);
    if (args[0] === 'repo') return JSON.stringify(repos.map((nameWithOwner) => ({ nameWithOwner })));
    if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify(lists[args[3]] ?? []);
    if (args[0] === 'pr') { if (failViews.includes(args[2])) throw new Error('view failed'); return JSON.stringify(views[args[2]] ?? {}); }
    throw new Error('bad');
  };
  return { runner, calls };
}

beforeEach(_resetCache);

test('owner guard drops other owners and never views them', async () => {
  const { runner, calls } = fake({ open: [pr('joshuahillard/a', 1), pr('evil/b', 2)] });
  const { pulls } = await getPulls({}, runner);
  assert.deepEqual(pulls.map((p) => p.repo), ['joshuahillard/a']);
  assert.ok(calls.every((c) => !c.includes('evil/b')));
  assert.ok(calls.filter((c) => c[0] === 'search').every((c) => c.includes('joshuahillard')));
});

test('owner comes from the gh login and is returned with the list', async () => {
  const { runner, calls } = fake({ login: 'sam', open: [pr('sam/a', 1), pr('joshuahillard/b', 2)] });
  const r = await getPulls({}, runner);
  assert.equal(r.owner, 'sam');
  assert.deepEqual(r.pulls.map((p) => p.repo), ['sam/a']);
  assert.ok(calls.filter((c) => c[0] === 'search').every((c) => c[c.indexOf('--owner') + 1] === 'sam'));
  await getPulls({ branch: 'x' }, runner);
  assert.equal(calls.filter((c) => c[0] === 'api').length, 1);
});

test('no gh login gives an empty list and no searches', async () => {
  const { runner, calls } = fake({ login: '', open: [pr('joshuahillard/a', 1)] });
  assert.deepEqual(await getPulls({}, runner), { pulls: [], owner: null });
  assert.ok(calls.every((c) => c[0] === 'api'));
});

test('checks counting, branch, review, merged skips view', async () => {
  const { runner, calls } = fake({
    open: [pr('joshuahillard/a', 1)],
    merged: [pr('joshuahillard/a', 2)],
    views: { 1: { headRefName: 'f', additions: 5, deletions: 2, reviewRequests: [{}], statusCheckRollup: [{ conclusion: 'SUCCESS' }, { state: 'SUCCESS' }, { conclusion: 'FAILURE' }] } },
  });
  const { pulls } = await getPulls({}, runner);
  assert.deepEqual(pulls[0].checks, { passed: 2, total: 3 });
  assert.equal(pulls[0].branch, 'f');
  assert.equal(pulls[0].additions, 5);
  assert.equal(pulls[0].reviewRequested, true);
  assert.equal(pulls[1].state, 'merged');
  assert.equal(calls.filter((c) => c[0] === 'pr').length, 1);
});

test('no branch keeps listing all open rows', async () => {
  const { runner } = fake({ open: [pr('joshuahillard/a', 1), pr('joshuahillard/a', 2)], views: { 1: { headRefName: 'x' }, 2: { headRefName: 'y' } } });
  assert.equal((await getPulls({}, runner)).pulls.length, 2);
});

test('failed detail drops the row', async () => {
  const { runner } = fake({ open: [pr('joshuahillard/a', 1), pr('joshuahillard/a', 2)], views: { 2: { headRefName: 'y' } }, failViews: ['1'] });
  assert.deepEqual((await getPulls({}, runner)).pulls.map((p) => p.number), [2]);
});

test('branch lookup uses --head as its own argv element and owner guard', async () => {
  const br = 'feat/x y;rm';
  const lists = { 'joshuahillard/a': [{ number: 7, title: 't', state: 'OPEN', isDraft: false, url: 'u', headRefName: br, additions: 3, deletions: 1, statusCheckRollup: [{ conclusion: 'SUCCESS' }], reviewRequests: [], updatedAt: 'x' }] };
  const { runner, calls } = fake({ repos: ['joshuahillard/a', 'evil/b', 'joshuahillard/c'], lists });
  const { pulls } = await getPulls({ branch: br }, runner);
  assert.deepEqual(pulls.map((p) => [p.repo, p.number, p.state, p.branch]), [['joshuahillard/a', 7, 'open', br]]);
  assert.deepEqual(pulls[0].checks, { passed: 1, total: 1 });
  const lc = calls.filter((c) => c[0] === 'pr' && c[1] === 'list');
  assert.equal(lc.length, 2);
  assert.ok(lc.every((c) => c[c.indexOf('--head') + 1] === br && c[2] === '--repo'));
  assert.ok(calls.every((c) => !c.includes('evil/b')));
  assert.ok(calls.some((c) => c[0] === 'repo' && c[2] === 'joshuahillard'));
});

test('branch results cache per branch', async () => {
  const { runner, calls } = fake({ repos: ['joshuahillard/a'] });
  await getPulls({ branch: 'one' }, runner);
  const n = calls.length;
  await getPulls({ branch: 'one' }, runner);
  assert.equal(calls.length, n);
  await getPulls({ branch: 'two' }, runner);
  assert.equal(calls.filter((c) => c[0] === 'repo').length, 1);
  assert.equal(calls.filter((c) => c[0] === 'pr' && c[1] === 'list').length, 2);
});

test('cache within 60 s', async () => {
  const { runner, calls } = fake({ open: [pr('joshuahillard/a', 1)] });
  await getPulls({}, runner);
  const n = calls.length;
  await getPulls({}, runner);
  assert.equal(calls.length, n);
});

test('failure gives empty list', async () => {
  const { pulls } = await getPulls({}, async () => { throw new Error('no gh'); });
  assert.deepEqual(pulls, []);
  assert.deepEqual((await getPulls({}, async () => 'not json')).pulls, []);
});
