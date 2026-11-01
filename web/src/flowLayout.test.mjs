import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutSession } from './flowLayout.ts';

const measure = (text, font) => text.length * (font === 'node' ? 7.2 : 6.6);

const LONG_TYPE = 'general-purpose-research-and-implementation-agent-with-a-very-long-name-xyz';
const LONG_REASON = 'Reason: this worker is chosen for a bounded implementation task at low effort because the contract is already written down and tested';

function sub(i, parent, over = {}) {
  const t = String(1000 + i);
  const working = i % 3 === 0;
  const s = {
    agent_id: `a${i}`,
    agent_type: i % 5 === 0 ? LONG_TYPE : i % 7 === 0 ? null : `builder-${i}`,
    parent,
    prompt: null,
    description: i % 4 === 0 ? `Description for agent number ${i}` : null,
    reason: i % 2 === 0 ? LONG_REASON : null,
    started: `2026-11-01T10:${t.slice(-2)}:00Z`,
    ended: working ? null : '2026-11-01T11:00:00Z',
    status: working ? 'working' : 'done',
    current_tool: null,
    tool_count: 0,
    last_message: null,
    trail: [],
    ...over,
  };
  if (i % 2 === 0) {
    s.current_tool = { name: 'Bash', summary: `run the long test command number ${i} --verbose --all`, tool_use_id: `tu${i}`, since: s.started };
  } else if (i % 3 === 1) {
    s.trail = [{ ts: s.started, kind: 'tool', text: 'Read', tool_name: 'Read', tool_use_id: `tr${i}`, iteration: 1 }];
  }
  return s;
}

function buildSession(n) {
  const subagents = {};
  let i = 0;
  const key = 'host:sess';
  const tops = [];
  for (let k = 0; k < 18; k++) { const s = sub(i++, key); subagents[s.agent_id] = s; tops.push(s); }
  for (let f = 0; f < 2; f++) {
    const foreman = sub(i++, key, { agent_type: 'foreman', current_tool: null, trail: [] });
    subagents[foreman.agent_id] = foreman;
    for (let c = 0; c < 3; c++) { const s = sub(i++, foreman.agent_id); subagents[s.agent_id] = s; }
  }
  void n;
  return {
    key, host: 'h', session_id: 'sess', cwd: null, project: 'agent-watch-project-name', model: null,
    permission_mode: null, source: null, started: '2026-11-01T09:00:00Z', last_seen: '2026-11-01T12:00:00Z',
    status: 'working', ask: null, ask_at: null,
    current_tool: { name: 'Task', summary: 'dispatch', tool_use_id: 'tus', since: '2026-11-01T09:00:00Z' },
    tool_count: 3, last_message: null, subagents, pending_dispatches: [], trail: [], iterations: 1, waiting_reason: null,
  };
}

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const fmt = (r) => `${r.id}@(${r.x},${r.y},${r.w},${r.h})`;

function checkNoOverlap(items, what) {
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++)
      assert.ok(!overlap(items[i], items[j]), `${what} overlap: ${fmt(items[i])} and ${fmt(items[j])}`);
}

function checkBounds(l, items, what) {
  for (const r of items) {
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= l.bounds.width + 1e-6 && r.y + r.h <= l.bounds.height + 1e-6,
      `${what} ${fmt(r)} outside bounds ${l.bounds.width}x${l.bounds.height}`);
  }
}

test('normal mode, maxWidth 1200', () => {
  const l = layoutSession(buildSession(), measure, { maxWidth: 1200 });
  checkNoOverlap(l.nodes, 'node');
  checkNoOverlap(l.labels, 'label');
  for (const lb of l.labels)
    for (const n of l.nodes)
      assert.ok(!overlap(lb, n), `label ${fmt(lb)} intersects node ${fmt(n)}`);
  checkBounds(l, l.nodes, 'node');
  checkBounds(l, l.labels, 'label');
  assert.ok(l.bounds.width <= 1200, `bounds.width ${l.bounds.width} > 1200`);
  const rows = new Set(l.nodes.filter((n) => n.kind === 'agent').map((n) => n.y));
  assert.ok(rows.size > 1, 'expected more than one row of agents');
  assert.ok(l.labels.length > 0, 'expected labels');
  assert.ok(l.nodes.some((n) => n.kind === 'tool'), 'expected tool leaves');
  for (const n of l.nodes) {
    assert.ok(n.w >= 120 && n.w <= 260, `node ${fmt(n)} width outside 120..260`);
    if (n.text !== n.full) assert.ok(n.text.includes('…') || n.text.endsWith('...'), `node ${n.id} truncated without ellipsis: ${n.text}`);
    if (measure(n.full, 'node') > n.w - 40) assert.notEqual(n.text, n.full, `node ${n.id} full text overflows but is not truncated`);
  }
  for (const lb of l.labels) {
    if (lb.text !== lb.full) assert.ok(lb.text.includes('…') || lb.text.endsWith('...'), `label ${lb.id} truncated without ellipsis`);
    if (measure(lb.full.slice(0, 48), 'label') > lb.w) assert.notEqual(lb.text, lb.full, `label ${lb.id} overflows but is not truncated`);
  }
});

test('compact mode, maxWidth 900', () => {
  const l = layoutSession(buildSession(), measure, { maxWidth: 900, compact: true });
  checkNoOverlap(l.nodes, 'node');
  checkBounds(l, l.nodes, 'node');
  assert.equal(l.labels.length, 0, 'compact mode must have no labels');
  assert.equal(l.nodes.filter((n) => n.kind === 'tool').length, 0, 'compact mode must have no tool leaves');
});

test('session with no subagents and a current_tool', () => {
  const s = buildSession();
  s.subagents = {};
  const l = layoutSession(s, measure, { maxWidth: 1200 });
  assert.equal(l.nodes.filter((n) => n.kind === 'session').length, 1);
  assert.equal(l.nodes.filter((n) => n.kind === 'tool').length, 1);
  assert.equal(l.nodes.length, 2);
  checkNoOverlap(l.nodes, 'node');
  checkBounds(l, l.nodes, 'node');
});
