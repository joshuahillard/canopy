import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTree } from './treeModel.ts';
import { axisTicks, fitWindow, laneColor, laneLine, laneSections, panWindow, splitPinned, problemCounts, problemSummary, zoomWindow } from './lanes.ts';

const T = s => `2026-11-01T00:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}Z`;
const tok = n => ({ input: n, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });
function worker(id, extra = {}) {
  return { agent_id: id, parent: 'H:s', agent_type: 'general-purpose', model: 'claude-opus-5-5', prompt: null, description: `Task ${id}`, reason: null,
    started: T(10), ended: null, status: 'working', current_tool: null, tool_count: 0, last_message: null, trail: [{ ts: T(50), kind: 'tool', tool_name: 'Read', text: 'a.ts' }],
    tokens: tok(100), tokensByModel: {}, usageMessageIds: [], ...extra };
}
function session(subagents, extra = {}) {
  return { key: 'H:s', host: 'H', session_id: 's', model: 'claude-opus-5-5', status: 'working', started: T(0), last_seen: T(100), ask: 'Build it', trail: [],
    current_tool: null, tool_count: 0, last_message: null, tokens: tok(500), tokensByModel: {}, usageMessageIds: [], pending_dispatches: [], iterations: 1,
    subagents: Object.fromEntries(subagents.map(w => [w.agent_id, w])), ...extra };
}
const now = Date.parse(T(60));

test('running lanes are pinned under the chat; the rest keep dispatch order with children under their parent', () => {
  const s = session([
    worker('a', { status: 'done', ended: T(40), started: T(5), last_message: 'Shipped the model. Tests pass.' }),
    worker('b', { started: T(20) }),
    worker('c', { parent: 'a', status: 'done', started: T(8), ended: T(30), last_message: 'Read it.' }),
  ]);
  const { main, now: pinned, rest } = laneSections(buildTree(s, { now }));
  assert.equal(main.branch.id, 'H:s');
  assert.deepEqual(pinned.map(l => l.branch.id), ['b']);
  assert.deepEqual(rest.map(l => [l.branch.id, l.indent]), [['a', 0], ['c', 1]]);
});

test('problems are counted and named', () => {
  const s = session([
    worker('a', { status: 'done', ended: T(40), last_message: 'Failed: tests could not run' }),
    worker('b', { trail: [], started: T(1) }),
    worker('c', { status: 'waiting' }),
  ]);
  const tree = buildTree(s, { now: Date.parse(T(59)) + 3 * 60_000 });
  const counts = problemCounts(tree);
  assert.equal(counts.failed, 1);
  assert.ok(counts.quiet >= 1);
  assert.match(problemSummary(counts), /1 failed · \d quiet/);
  assert.equal(problemSummary({ failed: 0, quiet: 0, waiting: 0 }), null);
});

test('lane line says what it is doing, or its result in a short phrase', () => {
  const tree = buildTree(session([worker('a', { status: 'done', ended: T(40), last_message: 'Shipped the timeline model with tests. Then more detail.' })]), { now });
  assert.equal(laneLine(tree.byId.get('a'), now), 'Shipped the timeline model with tests');
});

test('lane colour follows the model family', () => {
  const tree = buildTree(session([worker('a', { model: 'claude-fable-5-1' }), worker('b', { agent_type: 'codex', prompt: 'Model: gpt-6-astra' })]), { now });
  assert.equal(laneColor(tree.byId.get('a')), 'var(--model-fable)');
  assert.equal(laneColor(tree.byId.get('b')), 'var(--model-codex)');
});

test('zoom keeps the anchor in place and stays inside the fitted window; pan clamps', () => {
  const fit = { t0: 0, t1: 100_000 };
  const z = zoomWindow(fit, 2, 0.5, fit);
  assert.deepEqual(z, { t0: 25_000, t1: 75_000 });
  assert.deepEqual(zoomWindow(z, 0.1, 0.5, fit), fit);
  assert.deepEqual(panWindow(z, 10, fit), { t0: 50_000, t1: 100_000 });
  const tree = buildTree(session([worker('a')]), { now });
  const w = fitWindow(tree, now);
  assert.ok(w.t1 > now && w.t0 === tree.start);
});

test('axis ticks are elapsed time from the start, at most the asked count', () => {
  const ticks = axisTicks({ t0: 0, t1: 3_600_000 }, 0, 6);
  assert.ok(ticks.length <= 7 && ticks.length >= 4);
  assert.equal(ticks[0].label, '0');
  assert.equal(ticks.at(-1).label, '1h');
  assert.deepEqual(axisTicks({ t0: 0, t1: 60_000 }, 0, 4).map(t => t.label), ['0', '15s', '30s', '45s', '1m']);
});

test('the fitted window starts at the earliest bar when the chat start was recorded late', () => {
  const s = session([worker('a', { started: T(2) })], { started: T(30) });
  const tree = buildTree(s, { now });
  assert.equal(fitWindow(tree, now).t0, Date.parse(T(2)));
});

test('result phrases drop markdown marks', async () => {
  const { shortResult } = await import('./lanes.ts');
  assert.equal(shortResult('**Verified gaps:** I found `npx tsc` [docs](http://x). More.'), 'Verified gaps: I found npx tsc docs');
});

test('quiet workers are not pinned as running; a running child keeps its indent under a running dispatcher', () => {
  const later = Date.parse(T(59)) + 3 * 60_000;
  const busy = { trail: [{ ts: new Date(later - 1000).toISOString(), kind: 'tool', tool_name: 'Read', text: 'a.ts' }] };
  const s = session([worker('q', { trail: [] }), worker('p', busy), worker('c', { ...busy, parent: 'p', started: T(20) })]);
  const { now: pinned, rest } = laneSections(buildTree(s, { now: later }));
  assert.deepEqual(pinned.map(l => [l.branch.id, l.indent]), [['p', 0], ['c', 1]]);
  assert.deepEqual(rest.map(l => l.branch.id), ['q']);
});

test('a waiting worker is filed as waiting, never goes quiet, and carries its request', () => {
  const later = Date.parse(T(60)) + 10 * 60_000;
  const s = session([worker('w', { status: 'waiting', current_tool: { name: 'Bash', summary: 'npm test' }, trail: [{ ts: T(20), kind: 'message', text: 'needs permission' }] }),
    worker('m', { status: 'waiting', trail: [{ ts: T(20), kind: 'message', text: 'Claude needs your permission to use Edit' }] })]);
  s.subagents.w.current_tool.command = 'rm -rf ./dist && npm run build';
  for (const at of [now, later]) {
    const tree = buildTree(s, { now: at });
    assert.equal(tree.byId.get('w').status, 'waiting');
    assert.equal(tree.byId.get('w').request, 'Bash rm -rf ./dist && npm run build');
    assert.equal(tree.byId.get('m').request, 'Claude needs your permission to use Edit');
    assert.deepEqual(laneSections(tree).now.map(l => l.branch.id).sort(), ['m', 'w']);
    assert.equal(tree.branches.filter(b => b.status === 'quiet').length, 0);
    assert.equal(laneLine(tree.byId.get('w'), at), 'Bash rm -rf ./dist && npm run build');
  }
});

test('a waiting worker under a running dispatcher sits at the top of Needs you, not indented', () => {
  const s = session([worker('p'), worker('c', { parent: 'p', status: 'waiting', started: T(20) }), worker('d', { parent: 'p', started: T(21) })]);
  const tree = buildTree(s, { now });
  const { now: pinned } = laneSections(tree);
  assert.deepEqual(splitPinned(tree, pinned, true).map(l => [l.branch.id, l.indent]), [['c', 0]]);
  assert.deepEqual(splitPinned(tree, pinned, false).map(l => [l.branch.id, l.indent]), [['p', 0], ['d', 1]]);
});

test('axisTicks never repeats a label and respects max', () => {
  const before = axisTicks({ t0: 0, t1: 100000 }, 60000, 10);
  const labels = before.map(t => t.label);
  assert.equal(new Set(labels).size, labels.length, labels.join(','));
  assert.ok(axisTicks({ t0: 0, t1: 10000 }, 0, 10).length <= 10 + 1);
});

test('shortResult drops xml tags and a bare count', async () => {
  const { shortResult } = await import('./lanes.ts');
  assert.equal(shortResult('<summary> 1'), null);
  assert.equal(shortResult('<summary>Fixed the build.</summary> 1'), 'Fixed the build');
});
