import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dispatchWorking, liftLiveRuns } from './liveRun.ts';

const dispatch = (key, agentId) => ({ kind: 'dispatch', key, agentId, agentType: 'a', task: 't', reason: '', steps: [] });
const tools = (key, output) => ({ kind: 'tools', key, steps: [{ name: 'Read', input: {}, output }] });
const run = (key, ...rows) => ({ kind: 'run', key, rows });
const reply = (key) => ({ kind: 'message', key, text: 'hi', mine: false });

test('working dispatches before a reply are lifted with their numbers', () => {
  const blocks = [run('r', dispatch('d1', 'a1'), dispatch('d2', 'a2')), reply('m')];
  const { flow, live } = liftLiveRuns(blocks, new Set(['a1', 'a2']), true);
  assert.deepEqual(flow.map((b) => b.key), ['m']);
  assert.equal(live.length, 1);
  assert.equal(live[0].key, 'live:r');
  assert.deepEqual(live[0].numbers, [0, 1]);
  assert.deepEqual(live[0].rows.map((r) => r.key), ['d1', 'd2']);
});

test('a finished dispatch stays in the transcript', () => {
  const blocks = [run('r', dispatch('d1', 'a1')), reply('m')];
  const { flow, live } = liftLiveRuns(blocks, new Set(['other']), true);
  assert.equal(live.length, 0);
  assert.deepEqual(flow.map((b) => b.key), ['r', 'm']);
});

test('a mixed run splits and keeps the finished row in place', () => {
  const blocks = [run('r', tools('t1', 'ok'), dispatch('d1', 'a1')), reply('m')];
  const { flow, live } = liftLiveRuns(blocks, new Set(['a1']), false);
  assert.deepEqual(live[0].numbers, [1]);
  assert.deepEqual(flow.map((b) => b.key), ['r', 'm']);
  assert.deepEqual(flow[0].rows.map((r) => r.key), ['t1']);
});

test('a run with no message after it is unchanged', () => {
  const blocks = [reply('m'), run('r', dispatch('d1', 'a1'))];
  const { flow, live } = liftLiveRuns(blocks, new Set(['a1']), true);
  assert.equal(live.length, 0);
  assert.equal(flow, blocks);
});

test('a null-output tools row lifts only when busy and in the last run', () => {
  const blocks = [run('r1', tools('t1', null)), reply('m1'), run('r2', tools('t2', null)), reply('m2')];
  assert.equal(liftLiveRuns(blocks, new Set(), false).live.length, 0);
  const { flow, live } = liftLiveRuns(blocks, new Set(), true);
  assert.deepEqual(live.map((l) => l.key), ['live:r2']);
  assert.deepEqual(flow.map((b) => b.key), ['r1', 'm1', 'm2']);
});

test('a pending tool from an earlier turn is not lifted into the new turn', () => {
  const mine = { kind: 'message', key: 'u', text: 'next', mine: true };
  const blocks = [run('r1', tools('t1', null)), reply('m1'), mine, reply('m2')];
  assert.equal(liftLiveRuns(blocks, new Set(), true).live.length, 0);
  const cur = [run('r1', tools('t1', null)), reply('m1'), mine, run('r2', tools('t2', null)), reply('m2')];
  assert.deepEqual(liftLiveRuns(cur, new Set(), true).live.map((l) => l.key), ['live:r2']);
});

test('nothing lifted returns the same array', () => {
  const blocks = [run('r', tools('t1', 'ok')), reply('m')];
  assert.equal(liftLiveRuns(blocks, new Set(), true).flow, blocks);
});

test('a moved rail stays working between tool calls; a finished rail does not change', () => {
  const between = { ...dispatch('d1', 'a1'), steps: [{ name: 'Read', input: {}, output: 'ok' }], result: 'interim note' };
  assert.equal(dispatchWorking(between, false, true), true);
  assert.equal(dispatchWorking(between, true, false), false);
  assert.equal(dispatchWorking({ ...dispatch('d2', 'a2'), steps: [{ name: 'Read', input: {}, output: null }] }, true), true);
});
