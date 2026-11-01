import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutSession } from './flowLayout.ts';
import { costOf } from './prices.ts';

const session = () => ({ key: 'H:s', status: 'working', started: '2026-11-01T00:00:00Z', subagents: Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`a${i}`, { agent_id: `a${i}`, parent: i < 4 ? 'H:s' : `a${i % 4}`, started: `2026-11-01T00:00:${String(i).padStart(2, '0')}Z`, agent_type: `worker-${i}`, status: 'working', reason: 'A bounded implementation task with a long explanation' }])) });
test('Dagre places 24 workers below their parents without overlapping', () => {
  const layout = layoutSession(session());
  assert.equal(layout.nodes.length, 25);
  assert.equal(layout.edges.length, 24);
  for (const [i, a] of layout.nodes.entries()) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= layout.bounds.width && a.y + a.h <= layout.bounds.height);
    for (const b of layout.nodes.slice(i + 1)) assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h), `${a.id} overlaps ${b.id}`);
  }
  for (const edge of layout.edges) {
    const parent = layout.nodes.find(n => n.id === edge.from);
    const child = layout.nodes.find(n => n.id === edge.to);
    assert.ok(child.y > parent.y + parent.h);
    assert.equal(edge.reason, session().subagents[edge.to].reason);
  }
  assert.deepEqual(layoutSession(session()), layout);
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
