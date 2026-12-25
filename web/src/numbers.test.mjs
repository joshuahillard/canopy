import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';
import { chatTotals, dashboardActivity, WORKING_WINDOW_MS } from './numbers.ts';

// Bundle the browser boundary so tests exercise the real API mapper and sidebar merge.
const bundle = await build({
  stdin: {
    contents: "export { mergeLive } from './Sidebar.tsx'; export { listSessions } from './api.ts';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { mergeLive, listSessions } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const now = Date.parse('2026-11-01T12:00:00.000Z');
const at = minutes => new Date(now - minutes * 60_000).toISOString();
const hooks = (status = 'stale', subagents = {}) => ({ sessions: {
  'MAIN-PC:hook': {
    key: 'MAIN-PC:hook', host: 'MAIN-PC', session_id: 'hook', status, last_seen: at(50),
    started: at(60), ask: 'Build it', subagents,
  },
} });
const engine = (status, last) => ({ id: 'engine', host: 'MAIN-PC', claudeSessionId: 'hook', status, last, created: at(60) });

test('stale hooks survive idle and quiet running engines in Home and sidebar', t => {
  t.mock.method(Date, 'now', () => now);
  for (const live of [engine('idle', at(1)), engine('running', at(31)), engine('running', at(-1))]) {
    const state = hooks();
    const activity = dashboardActivity(state, [live], now);
    assert.equal(activity.chats.length, 1);
    assert.equal(activity.chats[0].status, 'stale');
    assert.equal(activity.agentsWorking, 0);
    assert.equal(mergeLive(state, [{ ...live, status: live.status === 'running' ? 'working' : live.status, updated: live.last }])[0].status, 'stale');
  }
});

test('fresh working engines resume stale hooks through the inclusive working boundary', () => {
  for (const age of [0, WORKING_WINDOW_MS]) {
    const activity = dashboardActivity(hooks(), [engine('running', new Date(now - age).toISOString())], now);
    assert.equal(activity.chats[0].status, 'working');
    assert.equal(activity.agentsWorking, 1);
  }
});

test('waiting children give Home and sidebar the same chat status', t => {
  t.mock.method(Date, 'now', () => now);
  const state = hooks('idle', { child: { status: 'waiting', last_seen: at(1) } });
  for (const lives of [[], [{ ...engine('idle', at(0)), updated: at(0) }]]) {
    const activity = dashboardActivity(state, lives, now);
    assert.equal(activity.chats[0].status, 'waiting');
    assert.equal(activity.waitingOnYou, 1);
    assert.equal(mergeLive(state, lives)[0].status, 'waiting');
  }
});

test('API activity timestamps keep long-running engines working in the sidebar', async t => {
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify([
    { id: 'long', status: 'running', created: at(60), last: at(1) },
  ])));
  const lives = await listSessions();
  assert.equal(lives[0].updated, at(1));
  assert.equal(dashboardActivity({ sessions: {} }, lives, now).agentsWorking, 1);
  assert.equal(mergeLive({ sessions: {} }, lives)[0].status, 'working');
});

test('Working holds a chat through a Stop that is followed by more work', async () => {
  const { holdWorking, TRAY_HOLD_MS } = await import('./numbers.ts');
  const seen = new Map();
  const t0 = 1_000_000;
  assert.deepEqual([...holdWorking([{ key: 'a', status: 'working' }], new Set(['a']), seen, t0)], ['a']);
  assert.deepEqual([...holdWorking([{ key: 'a', status: 'idle' }], new Set(), seen, t0 + 6_000)], ['a']);
  assert.deepEqual([...holdWorking([{ key: 'a', status: 'idle' }], new Set(), seen, t0 + TRAY_HOLD_MS)], []);
  assert.deepEqual([...holdWorking([{ key: 'a', status: 'waiting' }], new Set(), seen, t0 + 1_000)], []);
  assert.deepEqual([...holdWorking([{ key: 'b', status: 'idle' }], new Set(), seen, t0)], []);
});

test('A worker step newer than the last clock tick still counts as working', async () => {
  const { isWorking } = await import('./numbers.ts');
  const now = Date.parse('2026-11-03T04:54:08.000Z');
  assert.equal(isWorking({ status: 'working', last_seen: '2026-11-03T04:54:08.826Z' }, now), true);
});

test('A chat whose status says working but has had no activity for 30 minutes no longer counts', async () => {
  const { statusWorking, holdWorking, WORKING_WINDOW_MS, TRAY_HOLD_MS } = await import('./numbers.ts');
  const now = 10_000_000;
  assert.equal(statusWorking({ status: 'working', last: now - WORKING_WINDOW_MS }, now), true);
  assert.equal(statusWorking({ status: 'working', last: now - WORKING_WINDOW_MS - 1 }, now), false);
  assert.equal(statusWorking({ status: 'idle', last: now }, now), false);
  // A stuck chat leaves Working one hold after the window ends, instead of staying for good.
  const seen = new Map();
  const row = { key: 'x', status: 'working', last: now - WORKING_WINDOW_MS };
  const live = (t) => new Set(statusWorking({ ...row }, t) ? ['x'] : []);
  assert.equal(holdWorking([row], live(now), seen, now).has('x'), true);
  assert.equal(holdWorking([{ ...row, status: 'idle' }], live(now + 1), seen, now + TRAY_HOLD_MS + 1).has('x'), false);
  assert.equal(holdWorking([row], live(now + 1), seen, now + TRAY_HOLD_MS + 1).has('x'), false);
});

test('habit runs of a Canopy never become chat rows', () => {
  const run = { ...engine('idle', at(1)), id: 'habit', claudeSessionId: null, cwd: 'C:/p', canopy: true, title: 'Morning run' };
  const chat = { ...engine('idle', at(1)), id: 'chat', claudeSessionId: null, cwd: 'C:/p', title: 'A chat' };
  const rows = mergeLive({ sessions: {} }, [run, chat]);
  assert.deepEqual(rows.map((r) => r.title), ['A chat']);
});

test('a Gemini chat counts tokens and shows no cost', () => {
  const totals = chatTotals(null, [{ model: 'gemini-4-neon-low', tokens: { input: 1000, output: 10 } }]);
  assert.equal(totals.tokens, 1010);
  assert.equal(totals.cost, null);
});
