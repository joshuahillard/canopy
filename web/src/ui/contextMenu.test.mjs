import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classify, chatKeyOf, keyInit, place } from './contextMenuLogic.ts';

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

test('keyInit builds a keydown that reads back as the same binding on both systems', async () => {
  const { eventToKeys } = await import('../shortcuts.ts');
  for (const mac of [false, true]) {
    for (const keys of ['Mod+K', 'Mod+Shift+P', 'Alt+1', 'Mod+,', 'Shift+/', 'Mod+ArrowLeft']) {
      const init = keyInit(keys, mac);
      assert.equal(eventToKeys({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init }, mac), keys, `${keys} mac=${mac}`);
    }
  }
  assert.equal(keyInit('', false), null);
});

test('right-click Search uses the current palette keys instead of a fixed Ctrl+K', () => {
  const src = readFileSync(new URL('./ContextMenu.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /Search \(Ctrl\+K\)/);
  assert.match(src, /resolveBindings\(readSettings\(\)\.bindings\)\['app\.palette'\]/);
});

test('a choice runs after the menu leaves the page, so a rebound P or Mod+Enter Search is not taken as a menu key', () => {
  const src = readFileSync(new URL('./ContextMenu.tsx', import.meta.url), 'utf8');
  assert.match(src, /const pick = \(c: Choice\) => \{ flushSync\(close\); c\.run\(\); \};/);
  assert.match(src, /import \{ createPortal, flushSync \} from 'react-dom';/);
});
