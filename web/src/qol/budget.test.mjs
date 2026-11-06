import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { firedToday, markFired, nextWarning } = await import('./budget.ts');

test('a raised budget gets its own 80% and 100% warnings the same day', () => {
  store.clear();
  markFired(1, 40);
  assert.deepEqual(firedToday(40), [0.8, 1]);
  assert.deepEqual(firedToday(50), []);
  assert.equal(nextWarning(41, 50, firedToday(50)), 0.8);
  assert.equal(nextWarning(41, 40, firedToday(40)), null);
});
