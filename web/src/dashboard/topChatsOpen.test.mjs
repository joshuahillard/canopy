import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const widgets = readFileSync(fileURLToPath(new URL('./MoreWidgets.tsx', import.meta.url)), 'utf8');
const home = readFileSync(fileURLToPath(new URL('../Home.tsx', import.meta.url)), 'utf8');
const donut = readFileSync(fileURLToPath(new URL('./Donut.tsx', import.meta.url)), 'utf8');

test('top chats open only when resolve finds a sidebar row', () => {
  assert.doesNotMatch(widgets, /liveKey\(id\)/);
  assert.match(widgets, /const chat = resolve\(id\)/);
  assert.match(widgets, /if \(chat\) onOpen\(chat\.key\)/);
});

test('top chats map usage transcript ids through hook suffix and live claudeSessionId', () => {
  assert.match(home, /live\?\.claudeSessionId/);
  assert.match(home, /!chat\.key\.startsWith\('live:'\)/);
});

test('donut rows respect openable for pointer and pick', () => {
  assert.match(donut, /r\.pick !== false/);
});
