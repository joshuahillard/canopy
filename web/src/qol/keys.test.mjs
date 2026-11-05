import { test } from 'node:test';
import assert from 'node:assert/strict';
import { digitTabNumber, parseOpenChat, confirmHandOff } from './keys.ts';

const ev = (o) => ({ code: 'Digit3', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...o });
test('Alt+digit is ignored in an editable field', () => {
  assert.equal(digitTabNumber(ev({ altKey: true }), false, true), null);
  assert.equal(digitTabNumber(ev({ altKey: true }), false, false), 3);
});
test('Ctrl+digit still works in a text box off Mac', () => {
  assert.equal(digitTabNumber(ev({ ctrlKey: true }), false, true), 3);
});
test('Mac uses Cmd+digit only', () => {
  assert.equal(digitTabNumber(ev({ metaKey: true }), true, true), 3);
  assert.equal(digitTabNumber(ev({ altKey: true }), true, false), null);
  assert.equal(digitTabNumber(ev({ ctrlKey: true }), true, false), null);
});
test('AltGr and Shift never switch tabs', () => {
  assert.equal(digitTabNumber(ev({ ctrlKey: true, altKey: true }), false, false), null);
  assert.equal(digitTabNumber(ev({ metaKey: true, shiftKey: true }), true, false), null);
});
test('open-chat detail parses string and object forms', () => {
  assert.deepEqual(parseOpenChat('live:a'), { key: 'live:a', justCreated: false });
  assert.deepEqual(parseOpenChat({ key: 'live:a', justCreated: true }), { key: 'live:a', justCreated: true });
});
test('hand-off proceeds only when confirmed', () => {
  assert.equal(confirmHandOff(false, () => false), false);
  let msg = '';
  assert.equal(confirmHandOff(true, (m) => { msg = m; return true; }), true);
  assert.match(msg, /working right now/);
});
