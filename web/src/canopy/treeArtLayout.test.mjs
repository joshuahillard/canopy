import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTree } from './treeModel.ts';
import { ancestorsOf, focusFallback, layoutTree, wrapText, fitLine, overlaps, MIN_GAP, CROSS_GAP, alongPath, taperedOutline, metaText, USAGE_MISSING, NAME_LH, META_LH, LABEL_PAD } from './treeArtLayout.ts';

const T = s => new Date(Date.UTC(2026, 10, 1, 0, 0, 0) + s * 1000).toISOString();
const tok = n => ({ input: n, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });
const measure = (text, px) => text.length * px * 0.56;

function worker(id, extra = {}) {
  return { agent_id: id, parent: 'H:s', agent_type: 'general-purpose', model: 'claude-opus-5-5', prompt: null, description: `Task ${id}`, reason: null,
    started: T(10), ended: null, status: 'working', current_tool: null, tool_count: 0, last_message: null, trail: [], tokens: tok(100), tokensByModel: {}, usageMessageIds: [], ...extra };
}
function session(subagents) {
  return { key: 'H:s', host: 'H', session_id: 's', model: 'claude-opus-5-5', status: 'working', started: T(0), last_seen: T(600), ask: 'Build it', trail: [],
    current_tool: null, tool_count: 0, last_message: null, tokens: tok(500), tokensByModel: {}, usageMessageIds: [], pending_dispatches: [], iterations: 1,
    subagents: Object.fromEntries(subagents.map(w => [w.agent_id, w])) };
}
const at = Date.parse(T(600));

function labelBoxes(layout) {
  return layout.branches.map(b => ({ id: b.id, x: b.label.x, y: b.label.y, w: b.label.w, h: b.label.h }));
}

test('wrapText keeps every character and breaks long words', () => {
  const lines = wrapText('Build the illustrative tree renderer', 90, 11.5, measure);
  assert.equal(lines.join(' '), 'Build the illustrative tree renderer');
  assert.ok(lines.length >= 2);
  for (const l of lines) assert.ok(measure(l, 11.5) <= 90);
  const long = wrapText('abcdefghijklmnopqrstuvwxyz', 40, 11.5, measure);
  assert.equal(long.join(''), 'abcdefghijklmnopqrstuvwxyz');
  for (const l of long) assert.ok(measure(l, 11.5) <= 40);
});

test('fitLine cuts at a word boundary and fits the line', () => {
  assert.equal(fitLine('Short task', 200, 10.5, measure), 'Short task');
  const cut = fitLine('Review the canopy tree renderer and its hover card', 120, 10.5, measure);
  assert.ok(cut.endsWith('…'));
  assert.ok(measure(cut, 10.5) <= 120);
  assert.ok('Review the canopy tree renderer and its hover card'.startsWith(cut.slice(0, -1)));
  assert.equal('Review the canopy tree renderer and its hover card'[cut.length - 1], ' ', 'cut at a word boundary');
  assert.ok(measure(fitLine('Supercalifragilisticexpialidocious', 60, 10.5, measure), 10.5) <= 60);
});

test('long worker names show whole and only the task line is cut', () => {
  const longName = 'Rework the canopy tree label layout so that long worker names wrap onto several lines instead of ending in an ellipsis';
  const longTask = 'Measure every label against the panel edge, the trunk and its neighbours and keep the no overlap guarantee at every width';
  const many = Array.from({ length: 30 }, (_, i) => worker(`w${i}`, {
    description: i % 2 ? longName : 'Fix review', prompt: i % 2 ? null : `Reason: x\n${longTask} ${i}`, started: T(10 + i * 4), ended: T(30 + i * 4), status: 'done', last_message: 'ok',
  }));
  const tree = buildTree(session(many), { at });
  for (const width of [320, 400, 640]) {
    const layout = layoutTree(tree, { width, viewHeight: 900, measure });
    for (const b of layout.branches) {
      const branch = tree.byId.get(b.id);
      assert.equal(b.label.name.join(' '), branch.name, 'whole name');
      assert.ok(!b.label.name.join(' ').includes('…'), 'no ellipsis in a name');
      assert.equal(b.label.task.length, branch.task ? 1 : 0, 'task takes at most one line');
      if (branch.task) {
        const shown = b.label.task[0].replace(/…$/, '');
        assert.ok(branch.task.startsWith(shown), 'task cut from its start');
        assert.ok(branch.task.length === shown.length || branch.task[shown.length] === ' ', 'task cut at a word boundary');
      }
      assert.equal(b.label.h, b.label.name.length * NAME_LH + (b.label.task.length + b.label.meta.length) * META_LH + LABEL_PAD * 2, 'height counts every line');
    }
    const boxes = labelBoxes(layout);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      assert.ok(!overlaps(boxes[i], boxes[j]), `labels ${boxes[i].id} and ${boxes[j].id} overlap at ${width}`);
    }
  }
});

test('tree order is depth first with sibling positions', () => {
  const tree = buildTree(session([
    worker('a', { started: T(10) }), worker('b', { started: T(20) }),
    worker('a1', { parent: 'a', started: T(30) }), worker('a2', { parent: 'a', started: T(25) }),
  ]), { at });
  const layout = layoutTree(tree, { width: 400, viewHeight: 600, measure });
  assert.deepEqual(layout.order, ['H:s', 'a', 'a2', 'a1', 'b']);
  assert.deepEqual(layout.siblings.get('a1'), { pos: 2, size: 2 });
  assert.deepEqual(layout.siblings.get('b'), { pos: 2, size: 2 });
  assert.deepEqual(layout.siblings.get('H:s'), { pos: 1, size: 1 });
});

test('origins on one side keep the minimum gap and the trunk grows to fit', () => {
  const many = Array.from({ length: 94 }, (_, i) => worker(`w${i}`, { started: T(10 + i), ended: T(20 + i), status: 'done', last_message: 'ok' }));
  const tree = buildTree(session(many), { at });
  const layout = layoutTree(tree, { width: 320, viewHeight: 900, measure });
  assert.equal(layout.branches.length, 94);
  for (const side of [1, -1]) {
    const ys = layout.branches.filter(b => b.side === side).map(b => b.origin.y).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= MIN_GAP, `gap ${ys[i] - ys[i - 1]}`);
  }
  assert.ok(layout.height > 900);
});

test('labels never overlap each other, a branch, or the panel edge at 320, 400 and 640', () => {
  const many = Array.from({ length: 94 }, (_, i) => worker(`w${i}`, {
    description: i % 3 ? `Worker ${i} reviews the canopy tree renderer and its hover card` : `Short ${i}`,
    parent: i % 2 && i > 10 ? `w${i - 1}` : 'H:s', started: T(10 + i * 3), ended: i % 5 ? T(40 + i * 3) : null, status: i % 5 ? 'done' : 'working', last_message: 'ok', tokens: tok(i * 1000),
  }));
  const tree = buildTree(session(many), { at });
  for (const width of [320, 400, 640]) {
    const layout = layoutTree(tree, { width, viewHeight: 900, measure });
    const boxes = labelBoxes(layout);
    for (const b of boxes) {
      assert.ok(b.x >= -width / 2 + 4 && b.x + b.w <= width / 2 - 4, `label ${b.id} inside the panel at ${width}`);
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      assert.ok(!overlaps(boxes[i], boxes[j]), `labels ${boxes[i].id} and ${boxes[j].id} overlap at ${width}`);
    }
    for (const branch of layout.branches) {
      const extent = branch.points.reduce((r, p) => ({ x0: Math.min(r.x0, p.x), x1: Math.max(r.x1, p.x), y0: Math.min(r.y0, p.y), y1: Math.max(r.y1, p.y) }), { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity });
      const pad = branch.thick / 2;
      const box = { x: extent.x0 - pad, y: extent.y0 - pad, w: extent.x1 - extent.x0 + pad * 2, h: extent.y1 - extent.y0 + pad * 2 };
      for (const label of boxes) {
        if (label.id === branch.id) continue;
        // A parent's vertical section runs beside its crew's labels; the gap is horizontal, so test with the real path points.
        const hits = branch.points.some(p => p.x + pad > label.x && p.x - pad < label.x + label.w && p.y + pad > label.y && p.y - pad < label.y + label.h);
        assert.ok(!hits, `branch ${branch.id} crosses label ${label.id} at ${width} (${JSON.stringify(box)})`);
      }
    }
    for (const b of layout.branches) assert.equal(b.label.name.join(' '), tree.byId.get(b.id).name, 'full name kept');
  }
});

test('labels hugging the trunk from opposite sides never share a row', () => {
  // Short, quick workers with long names: every label is pushed against the trunk, as at the 1024 panel width.
  const many = Array.from({ length: 40 }, (_, i) => worker(`w${i}`, {
    description: `Research MCP and design tools ${i}`, started: T(10 + i), ended: T(12 + i), status: 'done', last_message: 'ok',
  }));
  const tree = buildTree(session(many), { at });
  for (const width of [320, 360, 400]) {
    const layout = layoutTree(tree, { width, viewHeight: 900, measure });
    const near = b => b.side === 1 ? b.label.x : -(b.label.x + b.label.w);
    const left = layout.branches.filter(b => b.side === -1), right = layout.branches.filter(b => b.side === 1);
    for (const l of left) for (const r of right) {
      const rows = l.label.y < r.label.y + r.label.h && r.label.y < l.label.y + l.label.h;
      assert.ok(!rows || near(l) + near(r) >= CROSS_GAP, `${l.id} and ${r.id} share a row ${near(l) + near(r)} px apart at ${width}`);
    }
    for (const b of layout.branches) assert.ok(near(b) >= 8, `${b.id} label clears the trunk`);
  }
});

test('missing usage has one phrasing and known parts still show', () => {
  const tree = buildTree(session([
    worker('none', { model: null, tokens: tok(0) }),
    worker('model', { tokens: tok(0) }),
    worker('both', { tokens: tok(1200) }),
  ]), { at });
  assert.equal(metaText(tree.byId.get('none')), USAGE_MISSING);
  assert.equal(metaText(tree.byId.get('model')), `Opus 5.5 · ${USAGE_MISSING}`);
  assert.doesNotMatch(metaText(tree.byId.get('both')), new RegExp(USAGE_MISSING));
  assert.match(metaText(tree.byId.get('both')), /tokens$/);
});

test('branch length follows duration on a sqrt scale and thickness follows tokens', () => {
  const tree = buildTree(session([
    worker('short', { started: T(10), ended: T(20), status: 'done', last_message: 'ok', tokens: tok(100) }),
    worker('long', { started: T(30), ended: T(430), status: 'done', last_message: 'ok', tokens: tok(10000) }),
  ]), { at });
  const layout = layoutTree(tree, { width: 400, viewHeight: 600, measure });
  const short = layout.byId.get('short'), long = layout.byId.get('long');
  assert.ok(long.length > short.length);
  assert.ok(long.length <= 0.46 * 400 + 0.01);
  assert.ok(short.length >= 36);
  assert.ok(Math.abs(long.thick - 7.5) < 0.01);
  assert.ok(short.thick < long.thick);
  assert.ok(long.origin.y < short.origin.y, 'newer branch sits higher on the trunk');
});

test('nested crew sprouts from the parent and leaves are capped', () => {
  const tree = buildTree(session([
    worker('p', { started: T(10), trail: Array.from({ length: 40 }, (_, i) => ({ ts: T(11 + i), kind: 'tool', tool_name: i % 2 ? 'Read' : 'Edit', text: 'x', iteration: 0 })) }),
    worker('k1', { parent: 'p', started: T(20) }),
    worker('k2', { parent: 'p', started: T(40) }),
  ]), { at });
  const layout = layoutTree(tree, { width: 400, viewHeight: 600, measure });
  const p = layout.byId.get('p'), k1 = layout.byId.get('k1'), k2 = layout.byId.get('k2');
  assert.equal(k1.depth, 2);
  assert.equal(Math.abs(k1.origin.x), Math.abs(p.tip.x), 'kid starts on the parent vertical section');
  assert.ok(k1.origin.y > k2.origin.y && k1.origin.y < p.origin.y, 'kids sit along the parent in time order');
  assert.ok(k2.tip.y > p.tip.y, 'parent tip is above its crew');
  assert.ok(p.leaves.length <= 10 && p.leaves.length >= 2);
  assert.ok(layout.trunk.leaves.length === 0);
});

test('alongPath and taperedOutline are well formed', () => {
  const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: -10 }];
  const mid = alongPath(pts, 0.5);
  assert.deepEqual([mid.x, mid.y], [10, 0]);
  assert.ok(taperedOutline(pts, 4).startsWith('M') && taperedOutline(pts, 4).endsWith('Z'));
});

test('empty session lays out a trunk alone', () => {
  const layout = layoutTree(buildTree(session([]), { at }), { width: 320, viewHeight: 500, measure });
  assert.equal(layout.branches.length, 0);
  assert.ok(layout.height >= 420);
});

test('order is a preorder: every parent comes before its crew and a subtree stays together', () => {
  const tree = buildTree(session([
    worker('a', { started: T(10) }), worker('b', { started: T(20) }),
    worker('a1', { parent: 'a', started: T(30) }), worker('a1x', { parent: 'a1', started: T(35) }), worker('b1', { parent: 'b', started: T(40) }),
  ]), { at });
  const { order, byId } = layoutTree(tree, { width: 400, viewHeight: 600, measure });
  assert.deepEqual(order, ['H:s', 'a', 'a1', 'a1x', 'b', 'b1']);
  assert.deepEqual(new Set(order.slice(1)), new Set(byId.keys()), 'every drawn branch is a treeitem exactly once');
});

test('focus falls back to the nearest ancestor still drawn, else the trunk', () => {
  const tree = buildTree(session([
    worker('a', { started: T(10) }), worker('a1', { parent: 'a', started: T(30) }), worker('a1x', { parent: 'a1', started: T(35) }),
  ]), { at });
  const path = ancestorsOf(tree, 'a1x');
  assert.deepEqual(path, ['a1', 'a', 'H:s']);
  assert.equal(focusFallback(path, new Map([['a', 1], ['a1', 1]]), 'H:s'), 'a1');
  assert.equal(focusFallback(path, new Map([['a', 1]]), 'H:s'), 'a');
  assert.equal(focusFallback(path, new Map(), 'H:s'), 'H:s');
  assert.equal(focusFallback([], new Map([['a', 1]]), 'H:s'), 'H:s');
});
