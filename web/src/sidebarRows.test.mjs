import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { ago, mergeLive } from './sidebarRows.tsx';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { ago, mergeLive } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('Yesterday is right on the day after the clocks change', () => {
  const tz = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    // US clocks fell back on 2026-11-01, so that day had 25 hours.
    assert.equal(ago(new Date(2026, 10, 1, 10).getTime(), new Date(2026, 10, 2, 12).getTime()), 'Yesterday');
    // They sprang forward on 2026-03-08, a 23 hour day.
    assert.equal(ago(new Date(2026, 2, 8, 10).getTime(), new Date(2026, 2, 9, 12).getTime()), 'Yesterday');
    assert.equal(ago(new Date(2026, 9, 30, 10).getTime(), new Date(2026, 10, 2, 12).getTime()), 'Oct 30');
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
});

test('a hook row titled by the live fallback keeps the first ask, not the latest', () => {
  const t = (ms) => new Date(ms).toISOString();
  const session = { key: 'h:1', host: 'h', session_id: 's1', cwd: '/p', project: 'p', started: t(1000), last_seen: t(3000), ask_at: t(3000), ask: 'second ask',
    trail: [{ kind: 'ask', text: 'first ask', ts: t(1000) }, { kind: 'ask', text: 'Continuing', ts: t(2000) }, { kind: 'ask', text: 'second ask', ts: t(3000) }], current_tool: null };
  const live = { id: 'L1', host: 'h', claudeSessionId: 's1', cwd: '/p', created: t(1000), updated: t(3000) };
  const [row] = mergeLive({ sessions: { 'h:1': session } }, [live]);
  assert.equal(row.title, 'first ask');
});

test('a chat that works and then waits on a permission shows as waiting, with or without a hook row', () => {
  const t = (ms) => new Date(ms).toISOString();
  const now = Date.now();
  const hook = { key: 'h:1', host: 'h', session_id: 's1', cwd: '/p', project: 'p', started: t(now - 9e4), last_seen: t(now - 1000), status: 'working', ask: 'go', trail: [{ kind: 'ask', text: 'go', ts: t(now - 9e4) }], current_tool: 'Bash' };
  const live = { id: 'L1', host: 'h', claudeSessionId: 's1', cwd: '/p', created: t(now - 9e4), updated: t(now - 2000), status: 'waiting' };
  assert.equal(mergeLive({ sessions: { 'h:1': hook } }, [live])[0].status, 'waiting');
  assert.equal(mergeLive({ sessions: {} }, [live])[0].status, 'waiting');
});
