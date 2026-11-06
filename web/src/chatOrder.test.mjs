import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byLast, byStarted } from './chatOrder.ts';

const row = (key, started, last) => ({ key, started, last });

test('least recent chat leads and the most recent goes to the bottom', () => {
  assert.deepEqual(byLast([row('c', 1, 300), row('a', 3, 100), row('b', 2, 200)]).map((r) => r.key), ['a', 'b', 'c']);
});
test('new activity moves a chat to the bottom', () => {
  assert.deepEqual(byLast([row('a', 100, 9999), row('b', 200, 210), row('c', 300, 310)]).map((r) => r.key), ['b', 'c', 'a']);
});
test('equal times fall back to key, and the input is not mutated', () => {
  const input = [row('z', 1, 5), row('m', 2, 5)];
  assert.deepEqual(byLast(input).map((r) => r.key), ['m', 'z']);
  assert.deepEqual(input.map((r) => r.key), ['z', 'm']);
});
test('byStarted puts the first started chat on top, ties by key', () => {
  assert.deepEqual(byStarted([row('c', 3, 1), row('b', 1, 9), row('a', 1, 5)]).map((r) => r.key), ['a', 'b', 'c']);
});
