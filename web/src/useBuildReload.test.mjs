import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unsentText } from './useBuildReload.ts';

const doc = ({ active = null, dialog = false, boxes = [] } = {}) => ({
  activeElement: active,
  querySelector: () => (dialog ? {} : null),
  querySelectorAll: () => boxes.map((value) => ({ value })),
});

test('a new build waits for text in a message box that is not focused', () => {
  assert.equal(unsentText(doc({ active: { tagName: 'BUTTON' }, boxes: ['', 'first prompt'] })), true);
  assert.equal(unsentText(doc({ active: { tagName: 'BUTTON' }, boxes: ['', '  '] })), false);
});

test('a focused checkbox is not unsent text, a text input with a value is', () => {
  assert.equal(unsentText(doc({ active: { tagName: 'INPUT', type: 'checkbox', value: 'on' } })), false);
  assert.equal(unsentText(doc({ active: { tagName: 'INPUT', type: 'text', value: 'abc' } })), true);
});

test('a focused date or time input counts as unsent, a checkbox does not', () => {
  assert.equal(unsentText(doc({ active: { tagName: 'INPUT', type: 'date', value: '2026-11-08' } })), true);
  assert.equal(unsentText(doc({ active: { tagName: 'INPUT', type: 'time', value: '09:30' } })), true);
  assert.equal(unsentText(doc({ active: { tagName: 'INPUT', type: 'checkbox', value: 'on' } })), false);
});

test('a new build waits while a dialog is open or a focused box has text', () => {
  assert.equal(unsentText(doc({ dialog: true })), true);
  assert.equal(unsentText(doc({ active: { tagName: 'INPUT', value: 'abc' } })), true);
  assert.equal(unsentText(doc({ active: { tagName: 'INPUT', value: '' } })), false);
  assert.equal(unsentText(doc({ active: { tagName: 'DIV', isContentEditable: true, textContent: 'x' } })), true);
  assert.equal(unsentText(doc()), false);
});
