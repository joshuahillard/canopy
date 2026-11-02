import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inFolder } from './folder.ts';
const w = (p) => p.split('/').join(String.fromCharCode(92));

test('equal and nested', () => {
  assert.equal(inFolder('C:/Users/x/Doc', 'C:/Users/x/Doc'), true);
  assert.equal(inFolder('C:/Users/x/Doc/a/b', 'C:/Users/x/Doc'), true);
});
test('trailing slashes', () => {
  assert.equal(inFolder('C:/Users/x/Doc/', 'C:/Users/x/Doc'), true);
  assert.equal(inFolder('C:/Users/x/Doc/a', 'C:/Users/x/Doc/'), true);
});
test('mixed slashes', () => {
  assert.equal(inFolder(w('C:/Users/x/Doc/a'), 'C:/Users/x/Doc'), true);
  assert.equal(inFolder('C:/Users/x/Doc/a', w('C:/Users/x/Doc')), true);
});
test('case-insensitive for Windows paths only', () => {
  assert.equal(inFolder('c:/users/X/doc/a', w('C:/Users/x/Doc')), true);
  assert.equal(inFolder('/home/Josh/a', '/home/josh'), false);
});
test('path boundary', () => {
  assert.equal(inFolder(w('C:/Users/x/Documents'), w('C:/Users/x/Doc')), false);
  assert.equal(inFolder('/home/josh/proj2', '/home/josh/proj'), false);
});
test('null folder matches everything', () => {
  assert.equal(inFolder('C:/anything', null), true);
  assert.equal(inFolder('', null), true);
});
test('empty cwd with a folder is false', () => {
  assert.equal(inFolder('', 'C:/Users/x'), false);
});
test('posix paths', () => {
  assert.equal(inFolder('/home/josh/proj/src', '/home/josh/proj'), true);
  assert.equal(inFolder('/home/josh/other', '/home/josh/proj'), false);
});
