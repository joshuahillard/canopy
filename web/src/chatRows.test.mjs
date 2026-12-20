import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { conversationRows, placeRuns, receiptOf, stepLabel } from './chatRows.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'node', loader: { '.css': 'empty' },
});
const { conversationRows, placeRuns, receiptOf, stepLabel } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('stepLabel reads present tense while running and past tense when done', () => {
  const cases = [
    [{ name: 'Bash', input: { command: 'npm test' } }, 'Ran npm test', 'Running npm test'],
    [{ name: 'Read', input: { file_path: '/a/x.ts' } }, 'Read x.ts', 'Reading x.ts'],
    [{ name: 'Edit', input: { file_path: '/a/x.ts' } }, 'Edited x.ts', 'Editing x.ts'],
    [{ name: 'Write', input: { file_path: '/a/x.ts' } }, 'Wrote x.ts', 'Writing x.ts'],
    [{ name: 'Grep', input: { pattern: 'foo' } }, 'Searched foo', 'Searching foo'],
    [{ name: 'SomeTool', input: {} }, 'Used some tool', 'Using some tool'],
  ];
  for (const [step, past, present] of cases) {
    assert.equal(stepLabel({ ...step, output: null }).label, past);
    assert.equal(stepLabel({ ...step, output: null }, true).label, present);
  }
});

test('foreman_record_workflow becomes a receipt with workflow, phase and local time', () => {
  const ts = new Date(2026, 11, 19, 9, 5).toISOString();
  const step = { name: 'mcp__plugin_foreman_foreman__foreman_record_workflow', input: { sessionPath: '/s', workflow: 'ceops-foreman', phase: 'complete' }, output: 'ok', ts };
  assert.deepEqual(receiptOf(step), { workflow: 'ceops-foreman', phase: 'complete', time: '09:05' });
  assert.equal(receiptOf({ name: 'Bash', input: {}, output: '' }), null);
  assert.equal(receiptOf({ ...step, input: 'record' }), null);
});

const run = (key) => ({ kind: 'run', key, rows: [{ kind: 'tools', key: `${key}-t`, steps: [] }] });
const text = (key, mine = false) => ({ kind: 'message', key, mine });

test('placeRuns merges a turn into one run after its reply', () => {
  const out = placeRuns([text('u', true), text('a1'), run('r1'), text('a2'), run('r2'), text('a3')]);
  assert.deepEqual(out.map(b => b.key), ['u', 'a1', 'a2', 'a3', 'r1']);
  assert.deepEqual(out.at(-1).rows.map(r => r.key), ['r1-t', 'r2-t']);
});

test('placeRuns keeps turns separate and keeps a tools-only turn', () => {
  const out = placeRuns([text('u1', true), run('r1'), text('a1'), text('u2', true), run('r2'), { kind: 'continuation', key: 'c' }, run('r3')]);
  assert.deepEqual(out.map(b => b.key), ['u1', 'a1', 'r1', 'u2', 'r2', 'c', 'r3']);
});

test('an error result with no text is a stopped row; with text it stays an error', () => {
  const items = [
    { kind: 'result', key: 'r1', ts: 't', isError: true },
    { kind: 'result', key: 'r2', ts: 't', isError: true, text: 'Out of credit' },
  ];
  assert.deepEqual(conversationRows(items, null, { events: [], tools: new Map(), texts: new Map() }), [{ kind: 'stopped', key: 'r1' }, { kind: 'error', key: 'r2', text: 'Out of credit' }]);
});

test('live tool items carry their timestamp onto the step', () => {
  const items = [{ kind: 'tool', key: 'k', ts: '2026-12-19T10:00:00Z', id: 'x', name: 'Bash', input: { command: 'ls' }, result: null }];
  assert.equal(conversationRows(items, null, { events: [], tools: new Map(), texts: new Map() })[0].steps[0].ts, '2026-12-19T10:00:00Z');
});
