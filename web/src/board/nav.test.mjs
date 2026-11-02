import { test } from 'node:test';
import assert from 'node:assert/strict';
import { focusAfterRemove, focusTarget } from './nav.ts';

const cols = [['a', 'b', 'c'], [], ['d'], ['e', 'f']];

test('up and down stay in the list and stop at its ends', () => {
  assert.equal(focusTarget(cols, 'b', 'ArrowUp'), 'a');
  assert.equal(focusTarget(cols, 'b', 'ArrowDown'), 'c');
  assert.equal(focusTarget(cols, 'a', 'ArrowUp'), null);
  assert.equal(focusTarget(cols, 'c', 'ArrowDown'), null);
});

test('left and right skip empty lists and clamp the row', () => {
  assert.equal(focusTarget(cols, 'c', 'ArrowRight'), 'd');
  assert.equal(focusTarget(cols, 'd', 'ArrowLeft'), 'a');
  assert.equal(focusTarget(cols, 'f', 'ArrowLeft'), 'd');
  assert.equal(focusTarget(cols, 'b', 'ArrowLeft'), null);
  assert.equal(focusTarget(cols, 'f', 'ArrowRight'), null);
  assert.equal(focusTarget(cols, 'd', 'ArrowRight'), 'e');
});

test('Home and End jump to the ends of the list', () => {
  assert.equal(focusTarget(cols, 'b', 'Home'), 'a');
  assert.equal(focusTarget(cols, 'b', 'End'), 'c');
  assert.equal(focusTarget(cols, 'a', 'Home'), null);
  assert.equal(focusTarget(cols, 'd', 'End'), null);
});

test('unknown card or key gives no target', () => {
  assert.equal(focusTarget(cols, 'zz', 'ArrowUp'), null);
  assert.equal(focusTarget(cols, 'a', 'PageDown'), null);
});

test('after a card leaves, focus goes to the next card, else the previous, else nowhere', () => {
  assert.equal(focusAfterRemove(cols, 'a'), 'b');
  assert.equal(focusAfterRemove(cols, 'c'), 'b');
  assert.equal(focusAfterRemove(cols, 'd'), null);
  assert.equal(focusAfterRemove(cols, 'x'), null);
});
