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
