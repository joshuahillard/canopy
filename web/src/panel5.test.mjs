import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: {
    contents: "export { isListed, workingChats } from './Sidebar.tsx'; export { fmtModelCost } from './components/homeParts.tsx'; export { stepLabel } from './Chat.tsx';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { isListed, workingChats, fmtModelCost, stepLabel } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('a working chat with no prompt stays out of the list unless it is open', () => {
  const empty = { key: 'a', empty: true, status: 'working' };
  assert.equal(isListed(empty), false);
  assert.equal(isListed(empty, 'b'), false);
  assert.equal(isListed(empty, 'a'), true);
  assert.equal(isListed({ key: 'c', status: 'idle' }), true);
  assert.equal(isListed({ key: 'hook-key', empty: true, live: { id: 'x1' } }, 'live:x1'), true, 'open Canopy chat matched by its live key');
});

test('working chat counts skip chats with no prompt', () => {
  const now = Date.now();
  const chats = [{ key: 'a', status: 'working', last: now, subagents: [] }];
  assert.equal(workingChats([{ key: 'a', empty: true, status: 'working' }], chats, now).length, 0);
  assert.equal(workingChats([{ key: 'a', status: 'working' }], chats, now).length, 1);
  const ctx = { lives: [{ id: 'x1', host: 'h', claudeSessionId: 's1' }], sessions: { hook: { key: 'hook', host: 'h', session_id: 's1' } } };
  assert.equal(workingChats([{ key: 'hook', empty: true, status: 'working' }], [{ key: 'hook', status: 'working', last: now, subagents: [] }], now, 'live:x1', ctx).length, 1);
});

test('unpriced models read No price; priced zero stays $0.00', () => {
  assert.equal(fmtModelCost('gpt-5.5', 0), 'No price');
  assert.equal(fmtModelCost('grok-4.7-high', 0), 'No price');
  assert.equal(fmtModelCost('claude-opus-5-5', 0), '$0.00');
  assert.equal(fmtModelCost('claude-opus-5-5[1m]', 0), '$0.00');
  assert.equal(fmtModelCost('claude-sonnet-5-5-20261101', 1.5), '$1.50');
});

test('a command row says Ran once, whether the step holds the command, its description or the server summary', () => {
  assert.equal(stepLabel({ name: 'Bash', input: 'Ran npx tsc' }).label, 'Ran npx tsc');
  assert.equal(stepLabel({ name: 'Bash', input: { command: 'npx tsc' } }).label, 'Ran npx tsc');
  assert.equal(stepLabel({ name: 'Bash', input: { command: 'npx tsc', description: 'Run the type check' } }).label, 'Ran the type check');
  assert.equal(stepLabel({ name: 'Bash', input: { command: 'run build' } }).label, 'Ran run build');
  assert.equal(stepLabel({ name: 'Bash', input: 'run build' }).label, 'Ran run build');
});
