import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { ago, mergeLive, isListed, workingChats } from './sidebarRows.tsx'; export { dashboardActivity } from './numbers.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { ago, mergeLive, isListed, workingChats, dashboardActivity } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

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

test('an empty hook row stays listed while its Canopy engine is attached', () => {
  const t = (ms) => new Date(ms).toISOString();
  const now = Date.now();
  const hook = { key: 'MAIN-PC:s1', host: 'MAIN-PC', session_id: 'claude-1', cwd: '/p', project: 'p', started: t(now - 5000), last_seen: t(now - 1000), status: 'working', ask: null, trail: [], current_tool: 'Bash', empty: true };
  const live = { id: 'L1', host: 'MAIN-PC', claudeSessionId: 'claude-1', cwd: '/p', created: t(now - 5000), updated: t(now - 1000), status: 'running', title: 'uxa draft' };
  const ctx = { lives: [live], sessions: { 'MAIN-PC:s1': hook } };
  const [row] = mergeLive({ sessions: { 'MAIN-PC:s1': hook } }, [live]);
  assert.equal(row.empty, false);
  assert.equal(row.key, 'MAIN-PC:s1');
  assert.equal(isListed(row, 'live:L1', ctx), true, 'open under live:<id> before the row is focused by hook key');
  const chats = dashboardActivity({ sessions: { 'MAIN-PC:s1': hook } }, [live], now).chats;
  assert.equal(workingChats([row], chats, now, 'live:L1', ctx).length, 1);
});

test('a chat that works and then waits on a permission shows as waiting, with or without a hook row', () => {
  const t = (ms) => new Date(ms).toISOString();
  const now = Date.now();
  const hook = { key: 'h:1', host: 'h', session_id: 's1', cwd: '/p', project: 'p', started: t(now - 9e4), last_seen: t(now - 1000), status: 'working', ask: 'go', trail: [{ kind: 'ask', text: 'go', ts: t(now - 9e4) }], current_tool: 'Bash' };
  const live = { id: 'L1', host: 'h', claudeSessionId: 's1', cwd: '/p', created: t(now - 9e4), updated: t(now - 2000), status: 'waiting' };
  assert.equal(mergeLive({ sessions: { 'h:1': hook } }, [live])[0].status, 'waiting');
  assert.equal(mergeLive({ sessions: {} }, [live])[0].status, 'waiting');
});

test('the project row has settings, a count that is not gated on busy, and marks the open page', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const side = read('./Sidebar.tsx'), row = read('./projects/ProjectRow.tsx');
  assert.match(row, /label=\{`Project settings for \$\{x\.name\}`\}/);
  assert.match(row, /aria-current=\{p\.selected \? 'page' : undefined\}/);
  assert.doesNotMatch(row, /!p\.busy && p\.count/);
  assert.doesNotMatch(side, /!busy && <Count/);
  assert.doesNotMatch(row + read('./sidebarMenus.tsx'), /text-\[12px\] tabular-nums/);
});

test('a project row opens only the project page and counts chats in nested projects', async () => {
  const { readFileSync } = await import('node:fs');
  const side = readFileSync(new URL('./Sidebar.tsx', import.meta.url), 'utf8');
  assert.match(side, /onSelect: \(\) => \{ setSheetOpen\(false\); if \(f\) openProjectPage\(f\); \}/);
  assert.match(side, /projectRows\.filter\(\(r\) => inOwnProject\(r, x, machineProjects\)\)/);
  assert.doesNotMatch(side, /inClosestProject/);
});

test('mergeLive carries the connector account: the live row first, then the hook session', () => {
  const t = (ms) => new Date(ms).toISOString();
  const hook = { key: 'h:1', host: 'h', session_id: 's1', cwd: '/p', project: 'p', started: t(1000), last_seen: t(3000), ask: 'hi', account: 'a2', trail: [], current_tool: null };
  const live = { id: 'L1', host: 'h', claudeSessionId: 's1', cwd: '/p', created: t(1000), updated: t(3000), account: 'a1' };
  assert.equal(mergeLive({ sessions: { 'h:1': hook } }, [live])[0].account, 'a1');
  assert.equal(mergeLive({ sessions: { 'h:1': hook } }, [{ ...live, account: null }])[0].account, 'a2');
  assert.equal(mergeLive({ sessions: { 'h:1': hook } }, [])[0].account, 'a2');
  assert.equal(mergeLive({ sessions: {} }, [{ ...live, claudeSessionId: null, account: undefined }])[0].account, undefined);
});
