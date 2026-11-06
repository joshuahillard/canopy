import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAcross } from './textMatch.ts';

test('offsets stay on the original text after a character that grows when lowercased', () => {
  const text = 'İstanbul and login here';
  const [hit] = findAcross([text], 'login');
  assert.deepEqual(hit, { start: [0, 13], end: [0, 18] });
  assert.equal(text.slice(hit.start[1], hit.end[1]), 'login');
});

test('a match never ends past its text, even at the end of a string with İ in it', () => {
  const text = 'İİ end';
  for (const h of findAcross([text], 'end')) assert.ok(h.end[1] <= text.length);
});

test('a phrase split by bold or code matches across the pieces', () => {
  const texts = ['run the ', 'npm test', ' command'];
  assert.deepEqual(findAcross(texts, 'the npm test command'), [{ start: [0, 4], end: [2, 8] }]);
  assert.deepEqual(findAcross(texts, 'NPM'), [{ start: [1, 0], end: [1, 3] }]);
});

test('every occurrence is found, case-insensitively', () => {
  assert.equal(findAcross(['Foo foo FOO'], 'foo').length, 3);
  assert.deepEqual(findAcross(['abc'], ''), []);
});
