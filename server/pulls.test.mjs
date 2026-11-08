import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { getPulls, originRepo, _resetCache } from './pulls.mjs';

const pr = (repo, number, extra = {}) => ({ repository: { nameWithOwner: repo }, number, title: `t${number}`, state: 'open', isDraft: false, url: `u${number}`, updatedAt: 'x', ...extra });

function fake({ open = [], merged = [], views = {}, heads = {}, failViews = [], login = 'joshuahillard' } = {}) {
  const calls = [];
  const runner = async (args) => {
    calls.push(args);
    if (args[0] === 'api') { if (!login) throw new Error('not logged in'); return `${login}\n`; }
    if (args[0] === 'search') return JSON.stringify(args.includes('--head') ? heads[args[args.indexOf('--head') + 1]] ?? [] : args.includes('--merged') ? merged : open);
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

test('B267: a failed detail keeps the search row', async () => {
  const { runner } = fake({ open: [pr('joshuahillard/a', 1), pr('joshuahillard/a', 2)], views: { 2: { headRefName: 'y' } }, failViews: ['1'] });
  const { pulls } = await getPulls({}, runner);
  assert.deepEqual(pulls.map((p) => [p.number, p.title, p.branch]), [[1, 't1', null], [2, 't2', 'y']]);
});

test('B134: branch lookup is one search with --head as its own argv element, then a view per hit', async () => {
  const br = 'feat/x;rm';
  const heads = { [br]: [pr('joshuahillard/a', 7, { state: 'open' }), pr('evil/b', 8), pr('joshuahillard/c', 9)] };
  const views = { 7: { state: 'OPEN', headRefName: br, additions: 3, deletions: 1, statusCheckRollup: [{ conclusion: 'SUCCESS' }], reviewRequests: [] }, 9: { headRefName: 'feat/x' } };
  const { runner, calls } = fake({ heads, views });
  const { pulls } = await getPulls({ branch: br }, runner);
  assert.deepEqual(pulls.map((p) => [p.repo, p.number, p.state, p.branch, p.additions]), [['joshuahillard/a', 7, 'open', br, 3]]);
  assert.deepEqual(pulls[0].checks, { passed: 1, total: 1 });
  const search = calls.filter((c) => c[0] === 'search');
  assert.equal(search.length, 1);
  assert.equal(search[0][search[0].indexOf('--head') + 1], br);
  assert.equal(search[0][search[0].indexOf('--owner') + 1], 'joshuahillard');
  assert.ok(calls.every((c) => !c.includes('evil/b')));
  assert.ok(!calls.some((c) => c[0] === 'repo'));
});

test('B134: a chat repo scopes the branch search with --repo and drops other repos', async () => {
  const heads = { b: [pr('org/app', 3), pr('org/other', 4)] };
  const views = { 3: { state: 'OPEN', headRefName: 'b' }, 4: { state: 'OPEN', headRefName: 'b' } };
  const { runner, calls } = fake({ heads, views });
  const { pulls, owner } = await getPulls({ branch: 'b', repo: 'org/app' }, runner);
  assert.deepEqual([owner, pulls.map((p) => p.repo)], ['org', ['org/app']]);
  const search = calls.find((c) => c[0] === 'search');
  assert.equal(search[search.indexOf('--repo') + 1], 'org/app');
  assert.ok(!search.includes('--owner') && !calls.some((c) => c[0] === 'api'));
});

test('B134: originRepo reads owner/name from the GitHub origin', async () => {
  assert.equal(await originRepo('/w', async () => 'git@github.com:org/app.git\n'), 'org/app');
  assert.equal(await originRepo('/w', async () => 'https://gitlab.com/org/app.git\n'), null);
  assert.equal(await originRepo('/w', async () => { throw new Error('no origin'); }), null);
});

test('branch results cache per branch', async () => {
  const { runner, calls } = fake();
  await getPulls({ branch: 'one' }, runner);
  const n = calls.length;
  await getPulls({ branch: 'one' }, runner);
  assert.equal(calls.length, n);
  await getPulls({ branch: 'two' }, runner);
  assert.equal(calls.filter((c) => c[0] === 'search').length, 2);
});

test('B090: a failed refresh backs off, then is tried again after the retry interval', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  let fail = true;
  let searches = 0;
  const { runner: ok } = fake({ open: [pr('joshuahillard/a', 1)] });
  const runner = async (args) => { if (args[0] === 'search') { searches++; if (fail) throw new Error('gh down'); } return ok(args); };
  assert.deepEqual((await getPulls({}, runner)).pulls, []);
  const n = searches;
  // While gh keeps failing, requests inside the retry window serve the cached list and spawn nothing.
  for (let i = 0; i < 5; i++) assert.deepEqual((await getPulls({}, runner)).pulls, []);
  assert.equal(searches, n);
  fail = false;
  t.mock.timers.tick(31_000);
  assert.deepEqual((await getPulls({}, runner)).pulls.map((p) => p.number), [1]);
});

test('concurrent requests share one in-flight refresh', async () => {
  let searches = 0;
  const { runner: ok } = fake({ open: [pr('joshuahillard/a', 1)] });
  const runner = async (args) => { if (args[0] === 'search') searches++; return ok(args); };
  await getPulls({}, runner);
  const one = searches;
  _resetCache();
  searches = 0;
  await Promise.all([getPulls({}, runner), getPulls({}, runner), getPulls({}, runner)]);
  assert.equal(searches, one);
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

test('rollup counts skipped and neutral checks as passing', async () => {
  const roll = ['SUCCESS', 'SKIPPED', 'NEUTRAL', 'FAILURE'].map((conclusion) => ({ conclusion }));
  const { runner } = fake({ open: [pr('joshuahillard/a', 1)], views: { 1: { headRefName: 'b', statusCheckRollup: roll } } });
  const { pulls } = await getPulls({}, runner);
  assert.deepEqual(pulls[0].checks, { passed: 3, total: 4 });
  _resetCache();
  const f = fake({ heads: { b: [pr('joshuahillard/a', 1)] }, views: { 1: { state: 'OPEN', headRefName: 'b', statusCheckRollup: roll } } });
  const r = await getPulls({ branch: 'b' }, f.runner);
  assert.deepEqual(r.pulls[0].checks, { passed: 3, total: 4 });
});

test('branch lookup lists the open pull before a merged one', async () => {
  const { runner } = fake({
    heads: { b: [pr('joshuahillard/a', 1, { updatedAt: '2026-11-07' }), pr('joshuahillard/a', 2, { updatedAt: '2026-11-01' }), pr('joshuahillard/a', 3, { updatedAt: '2026-11-05' })] },
    views: { 1: { state: 'MERGED', headRefName: 'b' }, 2: { state: 'OPEN', headRefName: 'b' }, 3: { state: 'OPEN', headRefName: 'b' } },
  });
  const { pulls } = await getPulls({ branch: 'b' }, runner);
  assert.deepEqual(pulls.map((p) => p.number), [3, 2, 1]);
});

test('invalid branch names are rejected before any gh call', async () => {
  const { runner, calls } = fake();
  for (const b of ['a..b', 'a b', '-x', 'a~1', 'a:b', 'a\x01b', 'a[b', 'x'.repeat(201)]) {
    await assert.rejects(getPulls({ branch: b }, runner), (e) => e.status === 400, JSON.stringify(b));
  }
  assert.equal(calls.length, 0);
});

test('branch cache is capped', async () => {
  const { runner, calls } = fake();
  for (let i = 0; i < 205; i++) await getPulls({ branch: `b${i}` }, runner);
  const before = calls.length;
  await getPulls({ branch: 'b204' }, runner);
  assert.equal(calls.length, before, 'newest stays cached');
  await getPulls({ branch: 'b0' }, runner);
  assert.ok(calls.length > before, 'oldest was dropped');
});
