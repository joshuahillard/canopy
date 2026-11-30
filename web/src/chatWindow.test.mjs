import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windowRows } from './chatWindow.ts';

const keys = Array.from({ length: 300 }, (_, i) => `k${i}`);

test('mounts the rows in view plus overscan', () => {
  const { indices, offsets } = windowRows({ keys, heights: new Map(), top: 0, height: 600, estimate: 100, overscan: 2 });
  assert.deepEqual(indices, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(offsets[300], 30000);
});

test('a scrolled window sits in the middle and forced rows stay mounted', () => {
  const heights = new Map([['k10', 50]]);
  const { indices } = windowRows({ keys, heights, top: 5000, height: 500, estimate: 100, overscan: 1, forced: new Set(['k299', 'k0']) });
  assert.ok(indices.includes(0) && indices.includes(299));
  assert.ok(indices.length < 12);
  assert.deepEqual(indices, [...indices].sort((a, b) => a - b));
});

test('measured heights move the window', () => {
  const heights = new Map(keys.map((k) => [k, 50]));
  const { indices } = windowRows({ keys, heights, top: 5000, height: 100, estimate: 100, overscan: 0 });
  assert.equal(indices[0], 100);
});

test('total height stays within one row as measurements arrive', () => {
  const ks = Array.from({ length: 69 }, (_, i) => `c${i}`);
  const real = 36;
  const total = (heights) => windowRows({ keys: ks, heights, top: 0, height: 600 }).offsets[ks.length];
  const heights = new Map();
  const first = total(heights);
  assert.ok(Math.abs(first - ks.length * real) <= real);
  for (let i = 0; i < 20; i++) heights.set(ks[i], real);
  assert.ok(Math.abs(total(heights) - ks.length * real) <= real);
  for (const k of ks) heights.set(k, real);
  assert.equal(total(heights), ks.length * real);
});

test('unmeasured rows take the measured average', () => {
  const heights = new Map([['k0', 40], ['k1', 60]]);
  const { offsets } = windowRows({ keys: keys.slice(0, 4), heights, top: 0, height: 10 });
  assert.equal(offsets[4], 40 + 60 + 50 + 50);
});

test('the fallback average ignores rows measured for other lists', () => {
  const heights = new Map([['k0', 40], ['x0', 60], ['x1', 60]]);
  const { offsets } = windowRows({ keys: ['k0', 'k1'], heights, top: 0, height: 10 });
  assert.equal(offsets[2], 80);
});
