import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { getPulls, _resetCache } from './pulls.mjs';

const pr = (repo, number, extra = {}) => ({ repository: { nameWithOwner: repo }, number, title: `t${number}`, state: 'open', isDraft: false, url: `u${number}`, updatedAt: 'x', ...extra });

function fake({ open = [], merged = [], views = {} } = {}) {
  const calls = [];
  const runner = async (args) => {
    calls.push(args);
    if (args[0] === 'search') return JSON.stringify(args.includes('--merged') ? merged : open);
    if (args[0] === 'pr') return JSON.stringify(views[args[2]] ?? {});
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

test('branch filter applies after cache', async () => {
  const { runner } = fake({ open: [pr('joshuahillard/a', 1), pr('joshuahillard/a', 2)], views: { 1: { headRefName: 'x' }, 2: { headRefName: 'y' } } });
  assert.equal((await getPulls({ branch: 'y' }, runner)).pulls[0].number, 2);
  assert.equal((await getPulls({}, runner)).pulls.length, 2);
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
