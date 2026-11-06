import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectChanges } from '../qol/fileChanges.ts';
import { agentReport, synopsisFiles } from './synopsisModel.ts';

let n = 0;
const ev = (tool_name, tool_input, extra = {}) => ({ ts: `2026-11-01T00:00:${String(n++).padStart(2, '0')}Z`, event: 'PostToolUse', tool_name, tool_use_id: `t${n}`, tool_input, tool_response: {}, agent_id: 'a1', ...extra });
const files = (events) => synopsisFiles(collectChanges(events));

test('Edit renders a diff block with counts', () => {
  const [f] = files([ev('Edit', { file_path: 'a.js', old_string: 'x\ny', new_string: 'x\nz' })]);
  assert.equal(f.path, 'a.js');
  assert.deepEqual([f.added, f.removed], [1, 1]);
  assert.match(f.markdown, /^```diff\n x\n-y\n\+z\n```$/);
  assert.equal(f.long, false);
});

test('Write create shows all lines added', () => {
  const [f] = files([ev('Write', { file_path: 'b.js', content: 'one\ntwo' }, { tool_response: { type: 'create' } })]);
  assert.equal(f.added, 2);
  assert.match(f.markdown, /\+one\n\+two/);
});

test('MultiEdit combines edits in one file', () => {
  const out = files([ev('MultiEdit', { file_path: 'c.js', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'd' }] })]);
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].added, out[0].removed], [2, 2]);
});

test('truncated input with no before text is flagged unknown', () => {
  const [f] = files([ev('Edit', { _truncated: true, text: '{"file_path":"d.js","new_string":"hello' })]);
  assert.equal(f.unknown, true);
  assert.match(f.markdown, /before text not saved/);
  assert.match(f.markdown, /\+hello/);
});

test('failed edit is excluded', () => {
  assert.deepEqual(files([ev('Edit', { file_path: 'e.js', old_string: 'a', new_string: 'b' }, { event: 'PostToolUseFailure' })]), []);
});

test('long flag past 30 diff lines', () => {
  const body = Array.from({ length: 40 }, (_, i) => `l${i}`).join('\n');
  const [f] = files([ev('Write', { file_path: 'f.js', content: body }, { tool_response: { type: 'create' } })]);
  assert.equal(f.long, true);
});

test('report prefers the dispatch result naming the agent', () => {
  const dispatch = { event: 'PostToolUse', tool_name: 'Agent', tool_response: { agentId: 'a1', content: [{ text: 'from dispatch' }] } };
  const stop = { event: 'SubagentStop', agent_id: 'a1', last_assistant_message: 'from stop' };
  assert.equal(agentReport([stop, dispatch], 'a1', 'fb'), 'from dispatch');
  assert.equal(agentReport([{ ...dispatch, tool_response: { agentId: 'other', text: 'no' } }, stop], 'a1', 'fb'), 'from stop');
  assert.equal(agentReport([{ ...dispatch, tool_response: 'agentId: a1 done' }], 'a1', null), 'agentId: a1 done');
});

test('report falls back, then null', () => {
  assert.equal(agentReport([], 'a1', 'fb'), 'fb');
  assert.equal(agentReport([], 'a1', null), null);
});

test('a code fence line in the file cannot close the diff block', () => {
  const [f] = files([ev('Edit', { file_path: 'README.md', old_string: '```\ncode\n```\nold', new_string: '```\ncode\n```\nnew' })]);
  const open = f.markdown.match(/^(`+)diff\n/)[1];
  assert.ok(open.length >= 4, f.markdown);
  assert.ok(f.markdown.endsWith(`\n${open}`));
  for (const line of f.markdown.split('\n').slice(1, -1)) assert.ok(!line.trimStart().startsWith(open), line);
});
