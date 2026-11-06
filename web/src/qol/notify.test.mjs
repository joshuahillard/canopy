import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changes, snapshot } from './notify.ts';

const session = (key, status, extra = {}) => ({ key, status, waiting_reason: null, ask: 'x', host: 'MAIN-PC', subagents: {}, ...extra });

test('headless runs, empty runs and skipped (archived or deleted) chats never notify', () => {
  const keys = ['run', 'blank', 'gone', 'chat'];
  const flags = { run: { headless: true }, blank: { empty: true } };
  const before = snapshot({ sessions: Object.fromEntries(keys.map((k) => [k, session(k, 'working', flags[k])])) });
  const after = { sessions: Object.fromEntries(keys.map((k) => [k, session(k, 'idle', flags[k])])) };
  assert.deepEqual(changes(before, after, (k) => k === 'gone').map((c) => c.key), ['chat']);
});
