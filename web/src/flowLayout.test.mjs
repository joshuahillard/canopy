import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutSession, CARD_HEIGHT, GAP } from './flowLayout.ts';
import { liveEvents, currentStep } from './canopy/live.ts';
import { costOf } from './prices.ts';

const session = (count = 24) => ({ key: 'H:s', model: 'claude-opus-5-5', status: 'working', started: '2026-11-01T00:00:00Z', trail: [], subagents: Object.fromEntries(Array.from({ length: count }, (_, i) => [`a${i}`, { agent_id: `a${i}`, parent: 'H:s', started: `2026-11-01T00:00:${String(i + 1).padStart(2, '0')}Z`, agent_type: `worker-${i}`, status: 'working', reason: 'A bounded implementation task', trail: [] }])) });
function assertNoOverlap(layout) {
  for (const [i, a] of layout.nodes.entries()) {
    assert.ok(a.x >= GAP && a.y >= GAP && a.x + a.w <= layout.bounds.width - GAP && a.y + a.h <= layout.bounds.height);
    for (const b of layout.nodes.slice(i + 1)) assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h), `${a.id} overlaps ${b.id}`);
  }
  for (const edge of layout.edges) {
    const parent = layout.nodes.find(n => n.id === edge.from);
    const child = layout.nodes.find(n => n.id === edge.to);
    assert.ok(child.y >= parent.y + parent.h + GAP);
    assert.ok(edge.path.startsWith(`M ${parent.x + parent.w / 2} ${parent.y + parent.h} C `));
    assert.ok(edge.path.endsWith(`, ${child.x + child.w / 2} ${child.y}`));
  }
}

for (const width of [360, 640]) for (const count of [1, 3, 9]) {
  test(`${count} workers at ${width}px have exact width, 12px gaps and no overlap`, () => {
    const s = session(count);
    const layout = layoutSession(s, { width });
    const columns = width > 560 ? 2 : 1;
    const cardWidth = (width - GAP * (columns + 1)) / columns;
    assert.equal(layout.nodes.length, count + 1);
    assert.equal(layout.columns, columns);
    assert.equal(layout.bounds.width, width);
    assert.deepEqual([layout.nodes[0].x, layout.nodes[0].y], [(width - cardWidth) / 2, GAP]);
    for (let i = 0; i < count; i++) {
      const n = layout.nodes[i + 1];
      const lastSingle = columns === 2 && i === count - 1 && count % 2;
      assert.equal(n.x, columns === 1 || lastSingle ? (width - cardWidth) / 2 : GAP + (i % 2) * (cardWidth + GAP));
      assert.equal(n.y, GAP + (1 + Math.floor(i / columns)) * (CARD_HEIGHT + GAP));
      assert.equal(n.w, cardWidth);
      assert.equal(n.h, CARD_HEIGHT);
    }
    assertNoOverlap(layout);
  });
}

test('two columns begin strictly above 560px', () => {
  assert.equal(layoutSession(session(3), { width: 560 }).columns, 1);
  assert.equal(layoutSession(session(3), { width: 561 }).columns, 2);
});

test('crew stays below its foreman and before the next branch at both widths', () => {
  const s = session(9);
  s.subagents.a1.parent = 'a0';
  s.subagents.a2.parent = 'a0';
  s.subagents.a3.parent = 'a2';
  for (const width of [360, 640]) {
    const layout = layoutSession(s, { width });
    assertNoOverlap(layout);
    assert.ok(layout.nodes.find(n => n.id === 'a4').y > layout.nodes.find(n => n.id === 'a3').y);
    assert.equal(layout.edges.find(e => e.to === 'a3').from, 'a2');
    assert.equal(new Set(layout.nodes.map(n => n.w)).size, 1);
  }
});

test('finished workers collapse per parent without hiding active descendants', () => {
  const s = session();
  for (let i = 4; i < 16; i++) {
    s.subagents[`a${i}`].status = 'done';
    s.subagents[`a${i}`].parent = 'a0';
    s.subagents[`a${i}`].tokens = { input: 10000, output: i === 4 ? 64000 : 0 };
  }
  s.subagents.a16.parent = 'a4';
  s.subagents.a17.parent = 'a4';
  s.subagents.a17.status = 'waiting';
  for (const width of [360, 640]) {
    const collapsed = layoutSession(s, { width });
    const summary = collapsed.nodes.find(n => n.summary);
    assert.equal(collapsed.nodes.filter(n => n.summary).length, 1);
    assert.deepEqual(summary.summary, { parentId: 'a0', count: 12, tokens: 184000, expanded: false });
    assertNoOverlap(collapsed);
    for (const w of Object.values(s.subagents).filter(w => w.status !== 'done')) assert.ok(collapsed.nodes.some(n => n.id === w.agent_id));
    assert.ok(collapsed.edges.some(e => e.from === summary.id && e.to === 'a17'));
    const expanded = layoutSession(s, { width, expanded: new Set(['a0']) });
    assert.equal(expanded.nodes.length, 26);
    assert.ok(expanded.nodes.find(n => n.summary).summary.expanded);
    assertNoOverlap(expanded);
  }
});

test('settling workers remain cards until their four-second hold expires', () => {
  const s = session(3);
  s.subagents.a0.status = 'done';
  s.subagents.a1.status = 'done';
  const held = layoutSession(s, { settling: new Set(['a0']) });
  assert.ok(held.nodes.some(n => n.id === 'a0'));
  assert.equal(held.nodes.find(n => n.summary).summary.count, 1);
  const folded = layoutSession(s);
  assert.equal(folded.nodes.find(n => n.summary).summary.count, 2);
  assert.ok(!folded.nodes.some(n => n.id === 'a0'));
});

test('ordering and positions do not depend on object insertion order, step text or tokens', () => {
  const s = session(9);
  const before = layoutSession(s, { width: 640 });
  s.subagents = Object.fromEntries(Object.entries(s.subagents).reverse());
  s.subagents.a2.current_tool = { summary: 'A much longer current step' };
  s.subagents.a3.tokens = { input: 99999 };
  const after = layoutSession(s, { width: 640 });
  const positions = l => l.nodes.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
  assert.deepEqual(positions(before), positions(after));
});

test('deep, empty, orphaned and cyclic trees fit without overlap', () => {
  const s = session();
  Object.values(s.subagents).forEach((w, i) => { w.parent = i ? `a${i - 1}` : s.key; });
  for (const width of [320, 360, 640, 720]) assertNoOverlap(layoutSession(s, { width }));
  s.subagents = {};
  assert.equal(layoutSession(s).nodes.length, 1);
  s.subagents = { a: { agent_id: 'a', parent: 'b', started: '' }, b: { agent_id: 'b', parent: 'a', started: '' }, c: { agent_id: 'c', parent: 'missing', started: '' } };
  const layout = layoutSession(s);
  assert.equal(layout.edges.length, 3);
  assert.ok(layout.edges.every(e => e.from === s.key));
  assertNoOverlap(layout);
});

test('Now merges agent events newest first and deduplicates mirrored lifecycle events', () => {
  const s = session(1);
  const end = { kind: 'end', ts: '2026-11-01T00:00:05Z', agent_id: 'a0', text: '' };
  s.subagents.a0.trail = [{ kind: 'tool', ts: '2026-11-01T00:00:04Z', text: 'npm test' }, end];
  s.subagents.a0.tokens = { input: 1000, output: 200 };
  s.trail = [end];
  const events = liveEvents(s, () => 'Grok 4.7 High');
  assert.equal(events[0].agentId, 'a0');
  assert.equal(events[0].text, 'worker-0 finished, 1.2k tokens');
  assert.equal(events.filter(e => e.text.includes('finished')).length, 1);
  assert.equal(events[1].text, 'worker-0 ran npm test');
  assert.ok(events.some(e => e.text === 'worker-0 started Grok 4.7 High'));
});

test('current step uses tool summary, then latest say, with plain punctuation', () => {
  const worker = session(1).subagents.a0;
  worker.trail = [{ kind: 'say', text: 'Reading files' }, { kind: 'say', text: 'Checking\u2014the layout' }];
  assert.equal(currentStep(worker), 'Checking, the layout');
  worker.current_tool = { summary: 'npm run build' };
  assert.equal(currentStep(worker), 'npm run build');
  worker.status = 'done';
  assert.equal(currentStep(worker), 'Finished');
});

test('cost estimates include input, output and both cache categories', () => {
  const tokens = { input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000 };
  assert.equal(costOf('claude-opus-5-5', tokens), 29.2);
  assert.equal(costOf('claude-sonnet-5-5-20261001', tokens), 14.6);
  assert.equal(costOf('claude-haiku-5-5', tokens), 0.735);
  assert.equal(costOf('unknown', tokens), 14.6);
  assert.equal(costOf(null), 0);
});
