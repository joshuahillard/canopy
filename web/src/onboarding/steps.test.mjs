import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepsFrom, outcomeFrom, shortPath } from './steps.ts';

const tool = (key, name, input, result = null) => ({ kind: 'tool', key, ts: '', id: key, name, input, result });
const result = (isError = false) => ({ kind: 'result', key: 'r', ts: '', isError });

test('Write becomes Created with a path from the Canopy folder', () => {
  const [s] = stepsFrom([tool('a', 'Write', { file_path: ['C:', 'Users', 'me', 'Vault', 'Canopy', 'Boards', 'Getting Started.md'].join(String.fromCharCode(92)) }, { content: 'ok', isError: false })]);
  assert.deepEqual(s, { key: 'a', text: 'Created Canopy/Boards/Getting Started.md', done: true, failed: false });
});
test('Bash mkdir is Made a folder, other tools use their name', () => {
  const lines = stepsFrom([tool('a', 'Bash', { command: 'mkdir -p "x/Chats"' }), tool('b', 'Glob', {}), { kind: 'assistant', key: 'c', ts: '', text: 'hi', streaming: false }]);
  assert.deepEqual(lines.map((l) => l.text), ['Made a folder', 'Glob']);
  assert.equal(lines[0].done, false);
});
test('a failed tool result marks the line failed', () => {
  assert.equal(stepsFrom([tool('a', 'Write', {}, { content: 'no', isError: true })])[0].failed, true);
});
test('shortPath falls back to the last two parts', () => {
  assert.equal(shortPath('/a/b/c/d.md'), 'c/d.md');
});
test('outcome: running, done, failed', () => {
  assert.equal(outcomeFrom([tool('a', 'Write', {})], false), 'running');
  assert.equal(outcomeFrom([result()], true), 'done');
  assert.equal(outcomeFrom([{ kind: 'error', key: 'e', ts: '', message: 'x' }], false), 'failed');
  assert.equal(outcomeFrom([tool('a', 'Write', {})], true), 'failed');
  assert.equal(outcomeFrom([result(true)], true), 'failed');
});
