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

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };

test('reload retries with backoff while the server is unreachable', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  setMachines({ user: '', setupDone: false, machines: [] });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) throw new TypeError('fetch failed');
    if (calls === 2) return new Response('', { status: 503 });
    return Response.json({ user: 'a', setupDone: true, machines: [m('BOX', true)] });
  });
  await reload();
  assert.equal(calls, 1);
  assert.equal(localHost(), 'LOCAL', 'a refused connection does not mark setup done');
  t.mock.timers.tick(999); await flush();
  assert.equal(calls, 1);
  t.mock.timers.tick(1); await flush();
  assert.equal(calls, 2);
  assert.equal(localHost(), 'LOCAL');
  t.mock.timers.tick(1999); await flush();
  assert.equal(calls, 2, 'second wait is 2 s');
  t.mock.timers.tick(1); await flush();
  assert.equal(calls, 3);
  assert.equal(localHost(), 'BOX');
});

test('reload falls back on a 404 and applies a good one', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
  setMachines({ user: '', setupDone: false, machines: [] });
  await reload();
  assert.equal(localHost(), 'LOCAL');
  t.mock.method(globalThis, 'fetch', async () => Response.json({ user: 'Josh', setupDone: false, machines: [m('MAIN-PC', true)] }));
  await reload();
  assert.equal(localHost(), 'MAIN-PC');
});

test('overlapping reloads: the newest call wins even when the older response lands last', async () => {
  const realFetch = globalThis.fetch;
  const pending = [];
  globalThis.fetch = () => new Promise((resolve) => pending.push(resolve));
  const res = (body) => ({ status: 200, ok: true, json: async () => body });
  try {
    const older = reload();
    const newer = reload();
    pending[1](res({ user: 'new', setupDone: true, machines: [m('NEW', true)] }));
    await newer;
    pending[0](res({ user: 'old', setupDone: true, machines: [m('OLD', true)] }));
    await older;
    assert.equal(localHost(), 'NEW');
  } finally {
    globalThis.fetch = realFetch;
  }
});
