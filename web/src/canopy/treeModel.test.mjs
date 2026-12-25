import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTree, followSentence, leafKind, treeMoments, workerModel } from './treeModel.ts';

const T = s => `2026-11-01T00:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}Z`;
const tok = n => ({ input: n, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });
function worker(id, extra = {}) {
  return { agent_id: id, parent: 'H:s', agent_type: 'general-purpose', model: 'claude-opus-5-5', prompt: null, description: `Task ${id}`, reason: null,
    started: T(10), ended: null, status: 'working', current_tool: null, tool_count: 0, last_message: null, trail: [], tokens: tok(100), tokensByModel: {}, usageMessageIds: [], ...extra };
}
function session(subagents) {
  return { key: 'H:s', host: 'H', session_id: 's', model: 'claude-opus-5-5', status: 'working', started: T(0), last_seen: T(100), ask: 'Build it', trail: [],
    current_tool: null, tool_count: 0, last_message: null, tokens: tok(500), tokensByModel: {}, usageMessageIds: [], pending_dispatches: [], iterations: 1,
    subagents: Object.fromEntries(subagents.map(w => [w.agent_id, w])) };
}

test('leaf kinds group tools', () => {
  assert.equal(leafKind('Read'), 'read');
  assert.equal(leafKind('Edit'), 'edit');
  assert.equal(leafKind('Grep'), 'search');
  assert.equal(leafKind('Bash'), 'run');
  assert.equal(leafKind('mcp__playwright__browser_click'), 'browser');
  assert.equal(leafKind('Agent'), 'agent');
  assert.equal(leafKind('Mystery'), 'other');
});

test('wrapper workers report the model on their Model line', () => {
  const m = workerModel(worker('a', { agent_type: 'codex', model: 'claude-haiku-5-5', prompt: 'Reason: review\nModel: gpt-6-astra\n' }));
  assert.equal(m.label, 'GPT-6 Astra');
  assert.equal(m.engine, 'codex');
  assert.equal(workerModel(worker('b', { agent_type: 'cursor', prompt: 'Model: grok-4.7-high' })).engine, 'grok');
});

test('a gemini wrapper and gemini model ids read as antigravity', () => {
  assert.equal(workerModel(worker('g', { agent_type: 'gemini', prompt: 'x' })).engine, 'antigravity');
  assert.equal(workerModel(worker('h', { agent_type: 'gemini', prompt: 'Model: gemini-4-neon-high' })).engine, 'antigravity');
  assert.equal(workerModel(worker('i', { agent_type: 'cursor', prompt: 'Model: gemini-4-neon-high' })).engine, 'antigravity');
});

test('a codex wrapper with no Model line shows the model from its transcript, else Codex GPT', () => {
  assert.equal(workerModel(worker('a', { agent_type: 'codex', prompt: 'Review this', engine_model: 'gpt-6.1-sol' })).label, 'GPT-6.1 Sol');
  const bare = workerModel(worker('b', { agent_type: 'codex', prompt: 'Review this' }));
  assert.equal(bare.label, 'Codex GPT');
  assert.notEqual(bare.label, workerModel(worker('c', { agent_type: 'cursor', prompt: 'x' })).label);
});

test('branches nest under their dispatcher and survive cycles', () => {
  const tree = buildTree(session([worker('a'), worker('b', { parent: 'a', started: T(20) }), worker('c', { parent: 'd' }), worker('d', { parent: 'c' })]), { at: Date.parse(T(100)) });
  assert.equal(tree.byId.get('b').parentId, 'a');
  assert.equal(tree.byId.get('b').depth, 2);
  assert.deepEqual(tree.trunk.children.sort(), ['a', 'c', 'd'].filter(id => tree.byId.get(id).parentId === 'H:s').sort());
  for (const b of tree.branches) assert.ok(tree.byId.has(b.parentId));
});

test('replay cutoff drops later branches and tools, and reopens later finishes', () => {
  const s = session([
    worker('a', { status: 'done', ended: T(60), last_message: 'All good', trail: [{ ts: T(15), kind: 'tool', tool_name: 'Read', text: 'x.ts', iteration: 0 }, { ts: T(50), kind: 'tool', tool_name: 'Edit', text: 'x.ts', iteration: 0 }] }),
    worker('b', { started: T(70) }),
  ]);
  const early = buildTree(s, { at: Date.parse(T(30)), now: Date.parse(T(100)) });
  assert.equal(early.byId.has('b'), false);
  assert.equal(early.byId.get('a').status, 'running');
  assert.equal(early.byId.get('a').tools.length, 1);
  assert.equal(early.byId.get('a').end, null);
  const late = buildTree(s, { at: Date.parse(T(100)) });
  assert.equal(late.byId.get('a').status, 'done');
  assert.equal(late.byId.get('a').result, 'All good');
  assert.deepEqual(late.byId.get('a').leaves.map(l => [l.kind, l.count]), [['read', 1], ['edit', 1]]);
});

test('failed result is flagged', () => {
  const tree = buildTree(session([worker('a', { status: 'done', ended: T(30), last_message: 'Build failed on tsc' })]), { at: Date.parse(T(100)) });
  assert.equal(tree.byId.get('a').status, 'failed');
});

test('follow sentence names the busiest running worker', () => {
  const s = session([worker('a', { agent_type: 'codex', prompt: 'Model: gpt-6-astra', description: 'Review Home', current_tool: { name: 'Read', summary: 'web/src/Home.tsx', tool_use_id: null, since: T(95) }, trail: [{ ts: T(95), kind: 'tool', tool_name: 'Read', text: 'web/src/Home.tsx', iteration: 0 }] })]);
  const sentence = followSentence(buildTree(s, { at: Date.parse(T(100)) }));
  assert.match(sentence, /^GPT-6 Astra \(Review Home\) is reading Home\.tsx, 1m in\.$/);
  const idle = followSentence(buildTree({ ...session([worker('a', { status: 'done', ended: T(30), last_message: 'ok' })]), status: 'idle' }, { at: Date.parse(T(100)) }));
  assert.equal(idle, 'Nothing running. 1 worker returned.');
});

test('moments are sorted and unique', () => {
  const m = treeMoments(session([worker('a', { ended: T(30) }), worker('b')]));
  assert.deepEqual(m, [...new Set(m)].sort((a, b) => a - b));
  assert.equal(m[0], Date.parse(T(0)));
});

test('replaying an idle chat after its last event shows it finished', () => {
  const s = { ...session([worker('a', { status: 'done', ended: T(30), last_message: 'ok', trail: [{ ts: T(20), kind: 'tool', tool_name: 'Read', text: 'a.ts', iteration: 0 }] })]), status: 'idle', last_seen: T(40) };
  const tree = buildTree(s, { at: Date.parse(T(60)), now: Date.parse(T(100)) });
  assert.equal(tree.trunk.status, 'done');
  assert.ok(tree.trunk.end !== null);
  assert.ok(treeMoments(s).includes(Date.parse(T(20))), 'worker tool calls are replay moments');
});

test('a quiet worker ends at its last activity so it does not stretch the trunk', () => {
  const s = { ...session([worker('a', { trail: [{ ts: T(20), kind: 'tool', tool_name: 'Read', text: 'a.ts', iteration: 0 }] })]), status: 'idle' };
  const b = buildTree(s, { at: Date.parse('2026-11-01T02:00:00Z') }).byId.get('a');
  assert.equal(b.status, 'quiet');
  assert.equal(b.end, Date.parse(T(20)));
});

test('workers that share a name show their task, then a number', () => {
  const tree = buildTree(session([
    worker('a', { agent_type: 'foreman-builder', description: null, prompt: 'Model: opus\nBuild the tree layout fix' }),
    worker('b', { agent_type: 'foreman-builder', description: null, prompt: 'Model: opus\nWrite the bounding box check' }),
    worker('c', { agent_type: 'foreman-builder', description: null, prompt: null }),
    worker('d', { agent_type: 'foreman-builder', description: null, prompt: null }),
  ]), { at: Date.parse(T(100)) });
  const labels = tree.branches.map(b => `${b.name}|${b.task}`);
  assert.equal(new Set(labels).size, labels.length);
  assert.equal(tree.byId.get('a').name, 'Foreman builder');
  assert.equal(tree.byId.get('a').task, 'Build the tree layout fix');
  assert.equal(tree.byId.get('c').name, 'Foreman builder (1)');
  assert.equal(tree.byId.get('c').task, null);
});

test('workers with the same description are told apart by their prompt task before a number', () => {
  const tree = buildTree(session([
    worker('a', { description: 'Fix review', prompt: 'Reason: x\nFix the tree pan' }),
    worker('b', { description: 'Fix review', prompt: 'Reason: x\nFix the home count' }),
  ]), { at: Date.parse(T(100)) });
  assert.equal(tree.byId.get('a').name, 'Fix review');
  assert.equal(tree.byId.get('a').task, 'Fix the tree pan');
  assert.equal(tree.byId.get('b').task, 'Fix the home count');
});

test('a long worker name is kept whole', () => {
  const long = 'Rework the canopy tree label layout so that long worker names wrap onto several lines instead of ending in an ellipsis';
  const tree = buildTree(session([worker('a', { description: long })]), { at: Date.parse(T(100)) });
  assert.equal(tree.byId.get('a').name, long);
  assert.equal(tree.byId.get('a').task, null);
});

test('a 3-level tree keeps every finished sibling as its own branch with the right parent', () => {
  const done = (id, parent, s) => worker(id, { parent, status: 'done', started: T(s), ended: T(s + 5) });
  const tree = buildTree(session([
    done('f', 'H:s', 10), done('c1', 'f', 20), done('c2', 'f', 21), done('w1', 'c1', 30), done('w2', 'c1', 31),
  ]), { at: Date.parse(T(100)) });
  assert.equal(tree.branches.length, 5);
  assert.deepEqual(tree.byId.get('f').children, ['c1', 'c2']);
  assert.deepEqual(tree.byId.get('c1').children, ['w1', 'w2']);
  assert.equal(tree.byId.get('w2').parentId, 'c1');
  assert.equal(tree.byId.get('w2').depth, 3);
  assert.equal(tree.branches.filter(b => b.status === 'done').length, 5);
});
