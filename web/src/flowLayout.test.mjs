import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitLandscape, followBox, clampCamera, cameraFor, READ_FLOOR, MAX_NODE_W, LANDSCAPE_NODE_WIDTH, COLUMN_GAP, centerOffset, fitScale, layoutSession, NODE_HEIGHT, NODE_WIDTH, WIDE_NODE_WIDTH, nodeWidthFor, ROW_GAP, GAP, PAD } from './flowLayout.ts';
import { liveEvents, currentStep, toolPhrase, workerName, cleanType, clampWords, activityLabel, tokensLabel, failed } from './canopy/live.ts';
import { costOf } from './prices.ts';

const session = (count = 24) => ({ key: 'H:s', model: 'claude-opus-5-5', status: 'working', started: '2026-11-01T00:00:00Z', trail: [], subagents: Object.fromEntries(Array.from({ length: count }, (_, i) => [`a${i}`, { agent_id: `a${i}`, parent: 'H:s', started: `2026-11-01T00:00:${String(i + 1).padStart(2, '0')}Z`, agent_type: `worker-${i}`, status: 'working', reason: 'A bounded implementation task', trail: [] }])) });
function assertNoOverlap(layout) {
  for (const [i, a] of layout.nodes.entries()) {
    assert.ok(a.x >= PAD && a.y >= GAP && a.x + a.w <= layout.bounds.width - PAD && a.y + a.h <= layout.bounds.height, `${a.id} is outside the panel`);
    for (const b of layout.nodes.slice(i + 1)) assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h), `${a.id} overlaps ${b.id}`);
  }
  for (const edge of layout.edges) {
    const parent = layout.nodes.find(n => n.id === edge.from);
    const child = layout.nodes.find(n => n.id === edge.to);
    assert.ok(child.y >= parent.y + parent.h + ROW_GAP);
    assert.ok(edge.path.startsWith(`M ${parent.x + parent.w / 2} ${parent.y + parent.h} `));
    assert.ok(edge.path.endsWith(` ${child.x + child.w / 2} ${child.y}`));
    // A rail runs down the side padding, so it never cuts through a node.
    if (edge.railX !== undefined) assert.ok(edge.railX < PAD || edge.railX > layout.bounds.width - PAD);
  }
}

for (const width of [360, 640]) for (const count of [1, 3, 9]) {
  test(`${count} workers at ${width}px use compact centered rows with no overlap`, () => {
    const s = session(count);
    const layout = layoutSession(s, { width });
    const columns = width > 500 ? 2 : 1;
    const NODE_WIDTH = nodeWidthFor(width);
    assert.equal(NODE_WIDTH, width > 480 ? WIDE_NODE_WIDTH : 220);
    assert.equal(layout.nodes.length, count + 1);
    assert.equal(layout.columns, columns);
    assert.equal(layout.bounds.width, width);
    assert.deepEqual([layout.nodes[0].x, layout.nodes[0].y, layout.nodes[0].w, layout.nodes[0].h], [(width - NODE_WIDTH) / 2, GAP, NODE_WIDTH, NODE_HEIGHT]);
    for (let i = 0; i < count; i++) {
      const n = layout.nodes[i + 1];
      const rowSize = Math.min(columns, count - Math.floor(i / columns) * columns);
      const rowWidth = rowSize * NODE_WIDTH + (rowSize - 1) * GAP;
      assert.equal(n.x, (width - rowWidth) / 2 + (i % columns) * (NODE_WIDTH + GAP));
      assert.equal(n.y, GAP + (1 + Math.floor(i / columns)) * (NODE_HEIGHT + ROW_GAP));
      assert.equal(n.w, NODE_WIDTH);
      assert.equal(n.h, NODE_HEIGHT);
    }
    assertNoOverlap(layout);
    assert.equal(layout.bounds.height, GAP + (1 + Math.ceil(count / columns)) * (NODE_HEIGHT + ROW_GAP) - ROW_GAP + GAP);
  });
}

test('a second column needs room for two nodes plus padding', () => {
  assert.equal(layoutSession(session(3), { width: 2 * PAD + 2 * NODE_WIDTH + GAP - 1 }).columns, 1);
  assert.equal(layoutSession(session(3), { width: 2 * PAD + 2 * NODE_WIDTH + GAP }).columns, 2);
  assert.equal(layoutSession(session(3), { width: 2 * PAD + 2 * WIDE_NODE_WIDTH + GAP }).columns, 2);
  assert.equal(nodeWidthFor(2 * PAD + 2 * WIDE_NODE_WIDTH + GAP), WIDE_NODE_WIDTH);
});

test('nodes are named by their task, with the agent type as the last resort', () => {
  const w = session(1).subagents.a0;
  assert.equal(workerName(w), 'A bounded implementation task');
  w.description = 'Tab walk with long titles';
  assert.equal(workerName(w), 'Tab walk with long titles');
  w.description = null; w.reason = null; w.prompt = 'Reason: Fable owns the flow chart.' + String.fromCharCode(10) + 'Do the thing';
  assert.equal(workerName(w), 'Fable owns the flow chart');
  w.prompt = null; w.agent_type = 'general-purpose';
  assert.equal(workerName(w), 'Worker');
  assert.equal(cleanType('foreman-worker'), 'Foreman worker');
  assert.equal(layoutSession(session(1)).nodes[1].name, 'A bounded implementation task');
});

test('long text cuts on a word boundary and units always follow numbers', () => {
  assert.equal(clampWords('Rerun Tab walk with long titles', 100), 'Rerun Tab walk with long titles');
  assert.equal(clampWords('Reading 08-settings-Plugins.png in the browser', 24), 'Reading…');
  assert.equal(clampWords('Rerun Tab walk with long titles and more', 24), 'Rerun Tab walk with…');
  assert.equal(tokensLabel(365), '365 tokens');
  assert.equal(tokensLabel(1900), '1.9k tokens');
});

test('a working node reads active until two quiet minutes, then quiet', () => {
  const w = session(1).subagents.a0;
  w.trail = [{ kind: 'tool', ts: '2026-11-01T00:10:00Z', text: 'x', tool_name: 'Read' }];
  const t = Date.parse('2026-11-01T00:10:05Z');
  assert.deepEqual(activityLabel(w, t), { text: 'active 5s ago', quiet: false });
  assert.deepEqual(activityLabel(w, t + 4 * 60_000), { text: 'quiet 4m', quiet: true });
  w.last_message = 'Blocked: the file is missing';
  assert.equal(failed(w), true);
  w.last_message = 'Done, three files changed';
  assert.equal(failed(w), false);
});

test('crew sits directly under its foreman and before the next branch at both widths', () => {
  const s = session(9);
  s.subagents.a1.parent = 'a0';
  s.subagents.a2.parent = 'a0';
  s.subagents.a3.parent = 'a2';
  for (const width of [360, 640]) {
    const layout = layoutSession(s, { width });
    assertNoOverlap(layout);
    const node = id => layout.nodes.find(n => n.id === id);
    assert.equal(node('a0').y + NODE_HEIGHT + ROW_GAP, node('a1').y);
    assert.ok(node('a4').y > node('a3').y);
    assert.equal(layout.edges.find(e => e.to === 'a3').from, 'a2');
    assert.equal(new Set(layout.nodes.map(n => n.w)).size, 1);
  }
});

test('finished siblings under a crew member each draw as their own node', () => {
  const s = session(4);
  s.subagents.a1.parent = 'a0';
  s.subagents.a2.parent = 'a1';
  s.subagents.a3.parent = 'a1';
  s.subagents.a2.status = 'done';
  s.subagents.a3.status = 'done';
  for (const width of [360, 640]) {
    const layout = layoutSession(s, { width });
    assert.equal(layout.nodes.length, 5);
    assert.ok(layout.nodes.every(n => !n.id.endsWith(':done')));
    assert.deepEqual(layout.edges.map(e => `${e.from}>${e.to}`).sort(), ['H:s>a0', 'a0>a1', 'a1>a2', 'a1>a3']);
    assertNoOverlap(layout);
  }
});

test('20 workers draw 20 nodes with no overlap', () => {
  const s = session(20);
  for (const w of Object.values(s.subagents)) w.status = 'done';
  for (const width of [360, 640]) {
    const layout = layoutSession(s, { width });
    assert.equal(layout.nodes.length, 21);
    assertNoOverlap(layout);
  }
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
  assert.deepEqual(before.nodes.map(n => n.id), ['H:s', ...Array.from({ length: 9 }, (_, i) => `a${i}`)]);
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

test('captions merge agent events newest first and deduplicate mirrored lifecycle events', () => {
  const s = session(1);
  const end = { kind: 'end', ts: '2026-11-01T00:00:05Z', agent_id: 'a0', text: '' };
  s.subagents.a0.trail = [{ kind: 'tool', ts: '2026-11-01T00:00:04Z', text: 'npm test', tool_name: 'Bash' }, end];
  s.subagents.a0.tokens = { input: 1000, output: 200 };
  s.trail = [end];
  const events = liveEvents(s, () => 'Grok 4.7 High');
  assert.equal(events[0].agentId, 'a0');
  assert.equal(events[0].text, 'A bounded implementation task finished, 1.2k tokens');
  assert.equal(events.filter(e => e.text.includes('finished')).length, 1);
  assert.equal(events[1].text, 'A bounded implementation task ran npm test');
  assert.ok(events.some(e => e.text === 'A bounded implementation task started on Grok 4.7 High'));
});

test('tool names become plain words', () => {
  assert.equal(toolPhrase('mcp__playwright__browser_navigate', 'mcp__playwright__browser_navigate'), 'opened a page in the browser');
  assert.equal(toolPhrase('mcp__playwright__browser_evaluate', ''), 'checked the page');
  assert.equal(toolPhrase('mcp__playwright__browser_take_screenshot', ''), 'took a screenshot');
  assert.equal(toolPhrase('Read', 'C:\\Users\\joshb\\web\\src\\Flow.tsx'), 'read Flow.tsx');
  assert.equal(toolPhrase('Edit', '/home/x/Home.tsx'), 'edited Home.tsx');
  assert.equal(toolPhrase('Write', 'notes.md'), 'edited notes.md');
  assert.equal(toolPhrase('Agent', 'Codex Sol: smoother chat motion'), 'sent Codex Sol: smoother chat motion');
  assert.equal(toolPhrase('Bash', 'Delete Home screenshot'), 'ran a command: Delete Home screenshot');
  assert.equal(toolPhrase('Bash', 'npm run build'), 'ran npm run build');
  assert.equal(toolPhrase('mcp__chrome-devtools__list_pages', ''), 'used chrome devtools to list pages');
});

test('current step reads as the present tense of the tool, then the latest say', () => {
  const worker = session(1).subagents.a0;
  worker.trail = [{ kind: 'say', text: 'Reading files' }, { kind: 'say', text: 'Checking\u2014the layout' }];
  assert.equal(currentStep(worker), 'Checking, the layout');
  worker.current_tool = { name: 'Bash', summary: 'npm run build' };
  assert.equal(currentStep(worker), 'Running npm run build');
  worker.current_tool = { name: 'Bash', summary: 'Delete Home screenshot' };
  assert.equal(currentStep(worker), 'Delete Home screenshot');
  worker.current_tool = { name: 'Edit', summary: 'C:/x/Flow.tsx' };
  assert.equal(currentStep(worker), 'Editing Flow.tsx');
  worker.current_tool = { name: 'mcp__playwright__browser_take_screenshot', summary: 'mcp__playwright__browser_take_screenshot' };
  assert.equal(currentStep(worker), 'Taking a screenshot');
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

test('sessionDuration freezes finished turns and runs working ones to now', async () => {
  const { sessionDuration } = await import('./numbers.ts');
  const started = '2026-11-01T10:00:00Z';
  const now = Date.parse('2026-11-01T14:00:00Z');
  assert.equal(sessionDuration({ status: 'done', started, last_seen: '2026-11-01T10:38:00Z' }, now), 38 * 60000);
  assert.equal(sessionDuration({ status: 'working', started, last_seen: '2026-11-01T10:38:00Z' }, now), 4 * 3600000);
  assert.equal(sessionDuration({ status: 'done', started, ended: '2026-11-01T10:05:00Z', last_seen: '2026-11-01T11:00:00Z' }, now), 5 * 60000);
  assert.equal(sessionDuration({ status: 'done' }, now), 0);
});

test('landscape layout runs left to right with depth columns', () => {
  const s = session(3);
  s.subagents.a0.status = 'done'; // keep it simple: nest a1 under a0, a2 under a1
  for (const w of Object.values(s.subagents)) w.status = 'working';
  s.subagents.a1.parent = 'a0';
  s.subagents.a2.parent = 'a1';
  const shallow = layoutSession(session(3), { width: 1600, direction: 'right' });
  const deep = layoutSession(s, { width: 1600, direction: 'right' });
  const at = id => deep.nodes.find(n => n.id === id);
  assert.ok(at('a0').x > at('H:s').x && at('a1').x > at('a0').x && at('a2').x > at('a1').x);
  const sibs = shallow.nodes.filter(n => n.id !== 'H:s');
  assert.equal(new Set(sibs.map(n => n.x)).size, 1);
  assert.equal(new Set(sibs.map(n => n.y)).size, 3);
  for (const e of deep.edges) {
    const a = deep.nodes.find(n => n.id === e.from), b = deep.nodes.find(n => n.id === e.to);
    assert.ok(b.x >= a.x + a.w);
    assert.ok(e.path.startsWith(`M ${a.x + a.w} ${a.y + a.h / 2} `));
    assert.ok(e.path.endsWith(` ${b.x} ${b.y + b.h / 2}`));
  }
  assert.ok(deep.bounds.width > shallow.bounds.width);
  assertNoOverlapLandscape(deep);
});

function assertNoOverlapLandscape(layout) {
  for (const [i, a] of layout.nodes.entries()) {
    assert.ok(a.x + a.w <= layout.bounds.width && a.y + a.h <= layout.bounds.height);
    for (const b of layout.nodes.slice(i + 1)) assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
  }
}

test('centerOffset centers short charts and never goes negative', () => {
  assert.equal(centerOffset(600, 200), 200);
  assert.equal(centerOffset(600, 600), 0);
  assert.equal(centerOffset(300, 900), 0);
  assert.equal(centerOffset(0, 100), 0);
});

test('fitScale shrinks to fit, never enlarges, and stops at the minimum', () => {
  assert.equal(fitScale(800, 600, 400, 300), 1);
  assert.equal(fitScale(800, 300, 800, 600), 0.5);
  assert.equal(fitScale(400, 900, 800, 600), 0.5);
  assert.equal(fitScale(100, 100, 1000, 1000), 0.4);
  assert.equal(fitScale(100, 100, 1000, 1000, 0.25), 0.25);
});

// Follow fit: N subagents chained across D depths.
const deepSession = (count, depths) => {
  const s = session(0);
  for (let i = 0; i < count; i++) {
    s.subagents[`d${i}`] = { agent_id: `d${i}`, parent: i % depths === 0 ? 'H:s' : `d${i - 1}`, started: `2026-11-01T00:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}Z`, agent_type: `w${i}`, status: 'working', reason: 'task', trail: [] };
  }
  return s;
};

test('landscape defaults are unchanged and report rows', () => {
  const s = deepSession(3, 1);
  const a = layoutSession(s, { direction: 'right' });
  const b = layoutSession(s, { direction: 'right', nodeW: LANDSCAPE_NODE_WIDTH, colGap: COLUMN_GAP, rowGap: GAP });
  assert.deepEqual(a, b);
  assert.equal(a.rows, 3);
  assert.equal(a.bounds.width, PAD * 2 + 2 * LANDSCAPE_NODE_WIDTH + COLUMN_GAP);
  assert.equal(a.bounds.height, GAP + 3 * (NODE_HEIGHT + GAP));
});

for (const [count, depths] of [[3, 1], [25, 4]]) for (const view of [{ w: 1300, h: 850 }, { w: 2100, h: 1250 }]) {
  test(`fit fills ${count} agents / ${depths} depths in ${view.w}x${view.h}`, () => {
    const r = fitLandscape(deepSession(count, depths), view);
    assert.equal(r.fits, true);
    assert.ok(r.scale >= READ_FLOOR);
    assert.ok(r.layout.nodes.every(n => n.w <= MAX_NODE_W));
    const b = r.layout.bounds;
    const fx = b.width * r.scale / view.w, fy = b.height * r.scale / view.h;
    assert.ok(fx <= 1.0001 && fy <= 1.0001, `overflow ${fx} ${fy}`);
    // Gaps absorb whatever node growth and the scale cap leave, so both axes fill.
    assert.ok(fx >= 0.98 && fy >= 0.98, `does not fill: ${fx} ${fy}`);
    assert.ok(r.offset.x >= 0 && r.offset.y >= 0);
  });
}

test('fit: 40 agents in 600x400 keep the natural layout at the read floor', () => {
  const r = fitLandscape(deepSession(40, 4), { w: 600, h: 400 });
  assert.equal(r.fits, false);
  assert.equal(r.scale, READ_FLOOR);
  assert.deepEqual(r.offset, { x: 0, y: 0 });
  assert.equal(r.layout.nodes[0].w, LANDSCAPE_NODE_WIDTH);
});

test('fit: a tall graph that overflows still fills the width at the read floor', () => {
  const view = { w: 1300, h: 500 };
  const r = fitLandscape(deepSession(25, 4), view);
  assert.equal(r.fits, false);
  assert.ok(r.scale >= READ_FLOOR);
  const fx = r.layout.bounds.width * r.scale / view.w;
  assert.ok(fx >= 0.98 && fx <= 1.0001, `width ${fx}`);
  assert.ok(r.layout.bounds.height * r.scale > view.h);
});

test('fit: tight gaps first, so 25 content-sized agents fit a 2560 panel above scale 1', () => {
  const heightOf = (w) => ('agent_id' in w && w.agent_id.length % 2 ? 36 : 54);
  const r = fitLandscape(deepSession(25, 4), { w: 2140, h: 1230 }, { heightOf });
  assert.equal(r.fits, true);
  assert.ok(r.scale > 1, `scale ${r.scale}`);
  assert.ok(r.layout.nodes.some(n => n.h === 36) && r.layout.nodes.some(n => n.h === 54));
  const fx = r.layout.bounds.width * r.scale / 2140, fy = r.layout.bounds.height * r.scale / 1230;
  assert.ok(fx <= 1.0001 && fy <= 1.0001 && Math.max(fx, fy) >= 0.98, `${fx} ${fy}`);
});

test('fit: a graph that overflows only vertically drops to the read floor and fills its width', () => {
  const view = { w: 2140, h: 1230 };
  const r = fitLandscape(deepSession(70, 2), view, { heightOf: () => 36 });
  assert.equal(r.fits, false);
  assert.equal(r.scale, READ_FLOOR);
  const fx = r.layout.bounds.width * r.scale / view.w;
  assert.ok(fx >= 0.98 && fx <= 1.0001, `width ${fx}`);
});

test('followBox unions matching nodes and returns null for none', () => {
  const { nodes } = layoutSession(deepSession(3, 1), { direction: 'right' });
  const [a, b] = [nodes[1], nodes[3]];
  assert.deepEqual(followBox(nodes, [a.id, b.id]), { x: a.x, y: a.y, w: Math.max(a.x + a.w, b.x + b.w) - a.x, h: b.y + b.h - a.y });
  assert.equal(followBox(nodes, ['nope']), null);
});

test('clampCamera centers an axis that fits and clamps one that does not', () => {
  const bounds = { width: 500, height: 2000 };
  const c = clampCamera({ x: 99, y: 99 }, { w: 1000, h: 800 }, 1, bounds);
  assert.equal(c.x, 250);
  assert.equal(c.y, 0);
  assert.equal(clampCamera({ x: 0, y: -5000 }, { w: 1000, h: 800 }, 1, bounds).y, -1200);
});

test('cameraFor centers a working box and uses focus when the box is too big', () => {
  const bounds = { width: 3000, height: 3000 }, view = { w: 1000, h: 800 };
  assert.deepEqual(cameraFor({ x: 1000, y: 1000, w: 200, h: 100 }, view, 1, bounds), { x: -600, y: -650 });
  assert.equal(cameraFor({ x: 0, y: 0, w: 2500, h: 100 }, view, 1, bounds, { x: 1800, y: 0, w: 200, h: 100 }).x, -1400);
  assert.deepEqual(cameraFor(null, view, 1, bounds), { x: 0, y: 0 });
  assert.equal(cameraFor({ x: 2900, y: 2900, w: 100, h: 100 }, view, 1, bounds).x, -2000);
});

test('a parent taller than its children span keeps every node inside the bounds', () => {
  const s = session(1);
  const heightOf = worker => ('agent_id' in worker ? 56 : 92);
  const margin = { x: 12, y: 12 };
  const layout = layoutSession(s, { direction: 'right', margin, heightOf });
  for (const n of layout.nodes) assert.ok(n.y >= margin.y, `${n.id} y ${n.y} is above the margin`);
  assert.ok(layout.bounds.height >= Math.max(...layout.nodes.map(n => n.y + n.h)) + margin.y);
});
