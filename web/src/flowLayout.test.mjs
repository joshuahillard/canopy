import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutSession, readableViewport, MIN_ZOOM } from './flowLayout.ts';
import { costOf } from './prices.ts';

const session = () => ({ key: 'H:s', status: 'working', started: '2026-11-01T00:00:00Z', subagents: Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`a${i}`, { agent_id: `a${i}`, parent: i < 4 ? 'H:s' : `a${i % 4}`, started: `2026-11-01T00:00:${String(i).padStart(2, '0')}Z`, agent_type: `worker-${i}`, status: 'working', reason: 'A bounded implementation task with a long explanation' }])) });
function assertNoOverlap(layout) {
  for (const [i, a] of layout.nodes.entries()) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= layout.bounds.width && a.y + a.h <= layout.bounds.height);
    for (const b of layout.nodes.slice(i + 1)) assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h), `${a.id} overlaps ${b.id}`);
  }
}
test('places 24 workers below their parents without overlapping', () => {
  const layout = layoutSession(session());
  assert.equal(layout.nodes.length, 25);
  assert.equal(layout.edges.length, 24);
  assertNoOverlap(layout);
  for (const edge of layout.edges) {
    const parent = layout.nodes.find(n => n.id === edge.from);
    const child = layout.nodes.find(n => n.id === edge.to);
    assert.ok(child.y > parent.y + parent.h);
    assert.equal(edge.reason, session().subagents[edge.to].reason);
  }
  assert.deepEqual(layoutSession(session()), layout);
});
test('22 full worker cards fit a 400px panel width at readable scale without overlap', () => {
  const s = session();
  s.subagents = Object.fromEntries(Object.entries(s.subagents).slice(0, 22).map(([id, worker]) => [id, { ...worker, parent: s.key }]));
  const layout = layoutSession(s, { width: 400 });
  assert.equal(layout.nodes.length, 23);
  assertNoOverlap(layout);
  assert.ok(layout.bounds.width * MIN_ZOOM <= 400);
  const children = layout.nodes.filter(n => n.id !== s.key);
  assert.equal(new Set(children.map(n => n.x)).size, 1);
  assert.ok(children[0].x > layout.nodes[0].x);
  const viewport = readableViewport(layout, 400, 600);
  assert.ok(viewport.zoom >= 0.75);
  const newest = children.find(n => n.id === 'a21');
  assert.equal((newest.x + newest.w / 2) * viewport.zoom + viewport.x, 200);
  assert.equal((newest.y + newest.h / 2) * viewport.zoom + viewport.y, 300);
  for (const n of layout.nodes) {
    assert.ok(n.x * viewport.zoom + viewport.x >= 0);
    assert.ok((n.x + n.w) * viewport.zoom + viewport.x <= 400);
  }
});
test('finished workers collapse per parent and expand without hiding live descendants', () => {
  const s = session();
  for (let i = 4; i < 16; i++) {
    s.subagents[`a${i}`].status = 'done';
    s.subagents[`a${i}`].parent = 'a0';
    s.subagents[`a${i}`].tokens = { input: 10000, output: i === 4 ? 64000 : 0 };
  }
  s.subagents.a16.parent = 'a4';
  s.subagents.a17.parent = 'a4';
  s.subagents.a17.status = 'waiting';
  const collapsed = layoutSession(s);
  const summary = collapsed.nodes.find(n => n.summary);
  assert.equal(collapsed.nodes.filter(n => n.summary).length, 1);
  assert.equal(summary.summary.count, 12);
  assert.equal(summary.summary.tokens, 184000);
  assert.equal(summary.summary.parentId, 'a0');
  assertNoOverlap(collapsed);
  for (const worker of Object.values(s.subagents).filter(w => w.status !== 'done')) assert.ok(collapsed.nodes.some(n => n.id === worker.agent_id && !n.summary));
  assert.ok(collapsed.edges.some(e => e.from === summary.id && e.to === 'a17'));
  const expanded = layoutSession(s, { expanded: new Set(['a0']) });
  assert.equal(expanded.nodes.length, 26);
  assert.ok(expanded.nodes.find(n => n.summary).summary.expanded);
  assertNoOverlap(expanded);
  assert.deepEqual(layoutSession(s), collapsed);
});
test('22 mixed workers keep one summary per parent and expand within the panel width', () => {
  const s = session();
  s.subagents = Object.fromEntries(Object.entries(s.subagents).slice(0, 22).map(([id, worker], i) => [id, { ...worker, parent: s.key, status: i < 12 ? 'done' : i === 20 ? 'waiting' : 'working' }]));
  for (const expanded of [new Set(), new Set([s.key])]) {
    const layout = layoutSession(s, { expanded });
    assertNoOverlap(layout);
    assert.ok(layout.bounds.width * MIN_ZOOM <= 400);
    assert.equal(layout.nodes.filter(n => n.summary).length, 1);
    assert.equal(layout.nodes.filter(n => !n.summary).length, expanded.size ? 23 : 11);
    assert.ok(layout.nodes.some(n => n.id === 'a20' && n.worker.status === 'waiting'));
  }
  s.subagents.a0.status = 'working';
  s.subagents.a1.parent = 'a0';
  const summaries = layoutSession(s).nodes.filter(n => n.summary).map(n => n.summary);
  assert.equal(summaries.length, 2);
  assert.equal(summaries.find(n => n.parentId === 'a0').count, 1);
  assert.equal(summaries.find(n => n.parentId === s.key).count, 10);
});
test('small sibling groups keep branches and deep trees retain the zoom floor', () => {
  const s = session();
  s.subagents = Object.fromEntries(Object.entries(s.subagents).slice(0, 2));
  const small = layoutSession(s);
  assert.equal(small.nodes[1].y, small.nodes[2].y);
  assert.notEqual(small.nodes[1].x, small.nodes[2].x);
  const deep = session();
  Object.values(deep.subagents).forEach((w, i) => { w.parent = i ? `a${i - 1}` : deep.key; });
  const layout = layoutSession(deep);
  assertNoOverlap(layout);
  const viewport = readableViewport(layout, 400, 300);
  assert.equal(viewport.zoom, MIN_ZOOM);
  const anchored = readableViewport(layout, 400, 300, 'a0');
  assert.notEqual(anchored.y, viewport.y);
});
test('empty, orphaned and cyclic trees remain usable', () => {
  const s = session();
  s.subagents = {};
  assert.equal(layoutSession(s).nodes.length, 1);
  s.subagents = { a: { agent_id: 'a', parent: 'b', started: '' }, b: { agent_id: 'b', parent: 'a', started: '' }, c: { agent_id: 'c', parent: 'missing', started: '' } };
  const layout = layoutSession(s);
  assert.equal(layout.edges.length, 3);
  assert.ok(layout.edges.every(e => e.from === s.key));
});
test('cost estimates include input, output and both cache categories', () => {
  const tokens = { input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000 };
  assert.equal(costOf('claude-opus-5-5', tokens), 29.2);
  assert.equal(costOf('claude-sonnet-5-5-20261001', tokens), 14.6);
  assert.equal(costOf('claude-haiku-5-5', tokens), 0.735);
  assert.equal(costOf('unknown', tokens), 14.6);
  assert.equal(costOf(null), 0);
});
