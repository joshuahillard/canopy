import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { copyText } from './copyText.ts';

const realNavigator = globalThis.navigator;
afterEach(() => {
  Object.defineProperty(globalThis, 'navigator', { value: realNavigator, configurable: true });
  delete globalThis.document;
});

function fakeDocument(result) {
  const log = { copied: null, removed: false };
  globalThis.document = {
    body: { appendChild: (el) => { log.el = el; } },
    createElement: () => ({ value: '', style: {}, setAttribute() {}, select() {}, remove() { log.removed = true; } }),
    execCommand: (cmd) => { log.copied = cmd === 'copy' ? log.el.value : null; return result; },
  };
  return log;
}

test('without the Clipboard API (plain http) it copies through a hidden textarea', async () => {
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  const log = fakeDocument(true);
  assert.equal(await copyText('C:/r/a.ts'), true);
  assert.equal(log.copied, 'C:/r/a.ts');
  assert.equal(log.removed, true);
});

test('a rejected Clipboard API call falls back, and a failed fallback reports false', async () => {
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => { throw new Error('denied'); } } }, configurable: true });
  fakeDocument(false);
  assert.equal(await copyText('x'), false);
});

test('the Clipboard API is used when it works', async () => {
  let got;
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (t) => { got = t; } } }, configurable: true });
  assert.equal(await copyText('hello'), true);
  assert.equal(got, 'hello');
});
