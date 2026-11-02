import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, chatKeyOf, place } from './contextMenuLogic.ts';

const probe = (hits, selection = '') => ({ closest: (s) => (hits.some((h) => s.includes(h)) ? {} : null), selection });

test('classify', () => {
  assert.equal(classify(probe(['textarea'])), 'skip');
  assert.equal(classify(probe(['role="tab"'])), 'chat');
  assert.equal(classify(probe(['a[href]'])), 'link');
  assert.equal(classify(probe([], 'hi')), 'selection');
  assert.equal(classify(probe(['data-message-id'])), 'message');
  assert.equal(classify(probe([])), 'page');
});

test('chatKeyOf', () => {
  assert.equal(chatKeyOf({ id: 'aw-tab-PC%3Aabc' }), 'PC:abc');
  assert.equal(chatKeyOf({ dataset: { chat: 'PC:x' } }), 'PC:x');
  assert.equal(chatKeyOf({ id: 'other' }), null);
});

test('place keeps menu inside viewport', () => {
  assert.deepEqual(place(10, 10, 200, 100, 800, 600), { left: 10, top: 10 });
  assert.deepEqual(place(790, 590, 200, 100, 800, 600), { left: 592, top: 492 });
  assert.deepEqual(place(-5, -5, 200, 100, 800, 600), { left: 8, top: 8 });
});
