import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostColor, hostLabel, hostNames, localHost, reload, setMachines } from './machines.ts';

const m = (name, local = false) => ({ name, label: `${name[0]}${name.slice(1).toLowerCase()}`, local });

test('helpers fall back before the config loads', () => {
  assert.equal(localHost(), 'LOCAL');
  assert.deepEqual(hostNames(), []);
  assert.equal(hostLabel('MAIN-PC'), 'MAIN-PC');
  assert.equal(hostColor('MAIN-PC'), 'var(--text-3)');
});

test('local machine leads and takes the main color for two machines', () => {
  setMachines({ user: 'Josh', setupDone: true, machines: [m('STREAM-PC'), m('MAIN-PC', true)] });
  assert.equal(localHost(), 'MAIN-PC');
  assert.deepEqual(hostNames(), ['MAIN-PC', 'STREAM-PC']);
  assert.equal(hostColor('MAIN-PC'), 'var(--main)');
  assert.equal(hostColor('STREAM-PC'), 'var(--stream)');
  assert.equal(hostColor('OTHER'), 'var(--text-3)');
  assert.equal(hostLabel('STREAM-PC'), 'Stream-pc');
});

test('one and three machines', () => {
  setMachines({ user: 'a', setupDone: true, machines: [m('BOX', true)] });
  assert.deepEqual(hostNames(), ['BOX']);
  setMachines({ user: 'a', setupDone: true, machines: [m('A'), m('B'), m('C')] });
  assert.equal(localHost(), 'A', 'no local machine falls back to the first');
  assert.deepEqual(['A', 'B', 'C'].map(hostColor), ['var(--main)', 'var(--stream)', 'var(--model-codex)']);
});

test('reload falls back on a failed fetch and applies a good one', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
  setMachines({ user: '', setupDone: false, machines: [] });
  await reload();
  assert.equal(localHost(), 'LOCAL');
  t.mock.method(globalThis, 'fetch', async () => Response.json({ user: 'Josh', setupDone: false, machines: [m('MAIN-PC', true)] }));
  await reload();
  assert.equal(localHost(), 'MAIN-PC');
});
