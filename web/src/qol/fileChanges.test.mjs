import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectChanges, editorUrl, sessionHasFileEdits } from './fileChanges.ts';

const post = (id, tool_name, tool_input, tool_response = {}) => ({ ts: id, event: 'PostToolUse', tool_name, tool_use_id: id, tool_input, tool_response });
const big = 'x'.repeat(3000);

test('a new file whose tool response was clipped is still marked new and counted', () => {
  const oldForm = post('1', 'Write', { file_path: 'C:/r/a.md', content: 'a\nb' },
    { _truncated: true, text: `{"type":"create","filePath":"C:/r/a.md","content":"${big.slice(0, 2000)}` });
  const newForm = post('2', 'Write', { file_path: 'C:/r/b.md', content: 'a\nb' },
    { type: 'create', filePath: 'C:/r/b.md', content: big.slice(0, 512), _truncated: true });
  const files = collectChanges([oldForm, newForm]);
  for (const path of ['C:/r/a.md', 'C:/r/b.md']) {
    const f = files.find((x) => x.path === path);
    assert.ok(f, path);
    assert.deepEqual([f.created, f.counted, f.added], [true, true, 2], path);
  }
});

test('a clipped input that kept its keys still finds the path, and its cut strings stay out of the totals', () => {
  const [f] = collectChanges([post('1', 'Edit', { file_path: 'C:/r/c.ts', old_string: big.slice(0, 900), new_string: big.slice(0, 900), _truncated: true })]);
  assert.equal(f.path, 'C:/r/c.ts');
  assert.deepEqual([f.edits[0].truncated, f.edits[0].known, f.counted], [true, false, false]);
});

test('an edit with only a PreToolUse event is listed but not counted', () => {
  const [f] = collectChanges([{ ts: '1', event: 'PreToolUse', tool_name: 'Edit', tool_use_id: 'e1', tool_input: { file_path: 'C:/r/d.ts', old_string: 'a', new_string: 'b' } }]);
  assert.deepEqual([f.edits.length, f.edits[0].confirmed, f.counted, f.added], [1, false, false, 0]);
});

test('PostToolUse keeps PreToolUse input when the hook omits tool_input', () => {
  const events = [
    { ts: '1', event: 'PreToolUse', tool_name: 'Write', tool_use_id: 'w1', tool_input: { file_path: 'C:/proj/r2a1-note.txt', content: 'ACACIA' } },
    { ts: '2', event: 'PostToolUse', tool_name: 'Write', tool_use_id: 'w1', tool_response: { type: 'create', filePath: 'C:/proj/r2a1-note.txt' } },
  ];
  const [f] = collectChanges(events);
  assert.equal(f.path, 'C:/proj/r2a1-note.txt');
  assert.deepEqual([f.created, f.edits[0].confirmed, f.edits.some((e) => !e.failed)], [true, true, true]);
});

test('a notebook cell replacement is not shown as all additions, an insert is', () => {
  const [replace] = collectChanges([post('1', 'NotebookEdit', { notebook_path: 'C:/r/n.ipynb', cell_id: 'c1', edit_mode: 'replace', new_source: 'a\nb' })]);
  assert.deepEqual([replace.edits[0].known, replace.counted], [false, false]);
  const [insert] = collectChanges([post('2', 'NotebookEdit', { notebook_path: 'C:/r/m.ipynb', edit_mode: 'insert', new_source: 'a\nb' })]);
  assert.deepEqual([insert.edits[0].known, insert.added, insert.removed], [true, 2, 0]);
});

test('a new file whose content was clipped is marked new but not counted', () => {
  const lines = Array.from({ length: 1000 }, (_, i) => `line ${i}`).join('\n');
  const [f] = collectChanges([post('1', 'Write', { file_path: 'C:/r/e.md', content: lines.slice(0, 2000), _truncated: true }, { type: 'create', filePath: 'C:/r/e.md' })]);
  assert.deepEqual([f.created, f.edits[0].known, f.counted, f.added], [true, false, false, 0]);
});

test('editorUrl encodes # and ? so the vscode link keeps the whole path', () => {
  assert.equal(editorUrl('C:\\r\\a b#c?d.ts'), 'vscode://file/C:/r/a%20b%23c%3Fd.ts');
});

test('sessionHasFileEdits is true for file tools on the chat or a worker', () => {
  const base = { subagents: {} };
  assert.equal(sessionHasFileEdits({ ...base, trail: [{ kind: 'tool', tool_name: 'Edit' }] }), true);
  assert.equal(sessionHasFileEdits({ ...base, trail: [{ kind: 'tool', tool_name: 'Grep' }] }), false);
  assert.equal(sessionHasFileEdits({ ...base, trail: [], trail_summary: { edits: 2 } }), true);
  assert.equal(sessionHasFileEdits({
    trail: [],
    subagents: { w: { trail: [{ kind: 'tool', tool_name: 'Write' }] } },
  }), true);
});
