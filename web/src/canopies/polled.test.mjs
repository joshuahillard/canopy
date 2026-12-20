import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPollStore, latestToken } from './polled.ts';

test('only the newest token is current', () => {
  const t = latestToken();
  const a = t.next();
  const b = t.next();
  assert.equal(t.isCurrent(a), false);
  assert.equal(t.isCurrent(b), true);
  t.invalidate();
  assert.equal(t.isCurrent(b), false);
});

const fakeEnv = () => {
  const e = { timers: new Set(), fire: null, listeners: 0 };
  e.setInterval = (f) => { e.timers.add(f); return f; };
  e.clearInterval = (t) => { e.timers.delete(t); };
  e.on = (f) => { e.listeners++; e.fire = f; return () => { e.listeners--; }; };
  return e;
};

test('a late response from an older request does not overwrite a newer one', async () => {
  const waits = [];
  const load = () => new Promise((res) => waits.push(res));
  const store = createPollStore(load, 1000, fakeEnv());
  const p1 = store.reload();
  const p2 = store.reload();
  waits[1]({ ok: true, data: 'new' });
  await p2;
  waits[0]({ ok: true, data: 'old' });
  await p1;
  assert.equal(store.get(), 'new');
});

test('subscribers share one poll that starts with the first and stops with the last', async () => {
  let loads = 0;
  const env = fakeEnv();
  const store = createPollStore(async () => ({ ok: true, data: ++loads }), 1000, env);
  const seen = [];
  const a = store.subscribe(() => seen.push('a'));
  const b = store.subscribe(() => seen.push('b'));
  await new Promise((r) => setImmediate(r));
  assert.equal(loads, 1, 'one load for two subscribers');
  assert.equal(env.timers.size, 1);
  assert.deepEqual(seen.sort(), ['a', 'b']);
  a();
  assert.equal(env.timers.size, 1);
  b();
  assert.equal(env.timers.size, 0);
  assert.equal(env.listeners, 0);
});

test('a failed load keeps the data already shown', async () => {
  let ok = true;
  const store = createPollStore(async () => (ok ? { ok: true, data: 'x' } : { ok: false, data: null }), 1000, fakeEnv());
  await store.reload();
  ok = false;
  await store.reload();
  assert.equal(store.get(), 'x');
});

test('two readers of one store share one load and one timer', async () => {
  let loads = 0;
  const env = fakeEnv();
  const store = createPollStore(async () => ({ ok: true, data: { n: ++loads } }), 15_000, env);
  const offList = store.subscribe(() => {});
  const offPage = store.subscribe(() => {});
  await new Promise((r) => setImmediate(r));
  assert.equal(loads, 1);
  assert.equal(env.timers.size, 1);
  assert.equal(env.listeners, 1);
  offList(); offPage();
  assert.equal(env.timers.size, 0);
});
