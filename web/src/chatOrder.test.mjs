import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byStart } from './chatOrder.ts';

const row = (key, started, last) => ({ key, started, last });

test('oldest started chat leads and new chats go to the bottom', () => {
  assert.deepEqual(byStart([row('c', 300, 300), row('a', 100, 100), row('b', 200, 200)]).map((r) => r.key), ['a', 'b', 'c']);
});
test('newer activity in a lower chat does not move it', () => {
  const before = [row('a', 100, 110), row('b', 200, 210), row('c', 300, 310)];
  const after = [row('a', 100, 110), row('b', 200, 210), row('c', 300, 9999)];
  assert.deepEqual(byStart(after).map((r) => r.key), byStart(before).map((r) => r.key));
  assert.deepEqual(byStart(after).map((r) => r.key), ['a', 'b', 'c']);
});
test('equal start times fall back to key, and the input is not mutated', () => {
  const input = [row('z', 5, 1), row('m', 5, 2)];
  assert.deepEqual(byStart(input).map((r) => r.key), ['m', 'z']);
  assert.deepEqual(input.map((r) => r.key), ['z', 'm']);
});
test('pinned chats lead through a stable sort and keep start order', () => {
  const pinned = new Set(['c', 'b']);
  const out = byStart([row('c', 300, 1), row('a', 100, 1), row('b', 200, 1)]).sort((x, y) => Number(pinned.has(y.key)) - Number(pinned.has(x.key)));
  assert.deepEqual(out.map((r) => r.key), ['b', 'c', 'a']);
});
