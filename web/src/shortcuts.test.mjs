import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BINDINGS, composing, eventToKeys, worksInTextBox } from './shortcuts.ts';

const key = (code, mods = {}) => ({ key: code.replace(/^Key/, '').toLowerCase(), code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

test('on macOS only Cmd is the shortcut modifier, so Ctrl text keys stay in the box', () => {
  assert.equal(eventToKeys(key('KeyK', { metaKey: true }), true), 'Mod+K');
  assert.equal(eventToKeys(key('KeyK', { ctrlKey: true }), true), 'Ctrl+K');
  assert.equal(eventToKeys(key('KeyN', { ctrlKey: true }), true), 'Ctrl+N');
});

test('on Windows Ctrl is the shortcut modifier', () => {
  assert.equal(eventToKeys(key('KeyK', { ctrlKey: true }), false), 'Mod+K');
  assert.equal(eventToKeys(key('KeyF', { metaKey: true }), false), 'Mod+F');
});

test('Jump to latest leaves Ctrl+End to the text box that has focus', () => {
  assert.equal(DEFAULT_BINDINGS.find((b) => b.id === 'session.jumpLatest').notInText, true);
});

test('the Enter that confirms Japanese or Chinese input on macOS counts as composing', () => {
  assert.equal(composing({ isComposing: false, keyCode: 229 }), true);
  assert.equal(composing({ isComposing: true, keyCode: 13 }), true);
  assert.equal(composing({ isComposing: false, keyCode: 13 }), false);
});

test('a custom macOS Ctrl chord works inside a text box like Cmd and Alt chords do', () => {
  assert.equal(worksInTextBox(eventToKeys(key('KeyK', { ctrlKey: true }), true)), true);
  assert.equal(worksInTextBox('Mod+K'), true);
  assert.equal(worksInTextBox('Alt+ArrowUp'), true);
  assert.equal(worksInTextBox('Escape'), true);
  assert.equal(worksInTextBox('J'), false);
  assert.equal(worksInTextBox('Shift+/'), false);
});

test('Palette and Sidebar Enter handlers ignore the Enter that confirms an IME composition', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['./Palette.tsx', './Sidebar.tsx']) {
    const text = readFileSync(new URL(f, import.meta.url), 'utf8');
    const enters = text.match(/=== 'Enter'/g) ?? [];
    const guarded = text.match(/=== 'Enter' && !composing\(/g) ?? [];
    assert.ok(enters.length > 0 && guarded.length === enters.length, `${f}: ${guarded.length}/${enters.length} Enter handlers guarded`);
  }
});
