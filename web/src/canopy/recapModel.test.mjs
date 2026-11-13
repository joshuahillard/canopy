import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRecap, recapMark, repoOf } from './recapModel.ts';

let n = 0;
const ev = (tool_name, tool_input, extra = {}) => ({ ts: `2026-11-01T00:00:${String(n++).padStart(2, '0')}Z`, event: 'PostToolUse', tool_name, tool_use_id: `t${n}`, tool_input, tool_response: {}, ...extra });
const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 };
const session = (extra = {}) => ({ key: 'h:s', host: 'h', session_id: 's', cwd: 'C:\\work\\proj', project: null, model: null, tokens, tokensByModel: {}, usageMessageIds: [],
  permission_mode: null, source: null, started: '2026-11-01T00:00:00Z', last_seen: '2026-11-01T00:10:00Z', status: 'idle', ask: 'Fix the thing', ask_at: null,
  current_tool: null, tool_count: 0, last_message: null, subagents: {}, pending_dispatches: [], trail: [], iterations: 1, waiting_reason: null, ...extra });
const sub = (id, extra = {}) => ({ model: null, tokens, tokensByModel: {}, usageMessageIds: [], agent_id: id, agent_type: 'foreman-builder', parent: 'h:s', prompt: null, description: 'Build ' + id,
  reason: 'bounded build', started: '2026-11-01T00:00:01Z', ended: '2026-11-01T00:00:09Z', status: 'done', current_tool: null, tool_count: 0, last_message: null, trail: [], ...extra });

test('empty session has nothing and never invents', () => {
  const r = buildRecap(session(), []);
  assert.deepEqual([r.docs, r.repos, r.agents, r.open, r.fileCount], [[], [], [], [], 0]);
  assert.equal(buildRecap(session({ ask: null }), []).title, null);
});

test('documents split from code files; vault flag and preview', () => {
  const r = buildRecap(session(), [
    ev('Write', { file_path: 'C:\\Users\\j\\Documents\\Library Nook\\note.md', content: '# Hi\nbody' }, { tool_response: { type: 'create' } }),
    ev('Edit', { file_path: '/home/j/docs/old.txt', old_string: 'a', new_string: 'b' }),
    ev('Edit', { file_path: 'C:\\work\\proj\\src\\a.ts', old_string: 'x', new_string: 'y' }),
  ]);
  assert.equal(r.docs.length, 2);
  const note = r.docs.find((d) => d.name === 'note.md');
  assert.equal(note.vault, true);
  assert.equal(note.created, true);
  assert.equal(note.preview, '# Hi\nbody');
  const txt = r.docs.find((d) => d.name === 'old.txt');
  assert.equal(txt.vault, false);
  assert.equal(txt.preview, null);
  assert.equal(r.repos.length, 1);
  assert.equal(r.fileCount, 3);
});

test('repo grouping with Windows and POSIX paths', () => {
  assert.equal(repoOf('C:\\Users\\j\\Documents\\Personal\\canopy\\web\\a.ts', null), 'canopy');
  assert.equal(repoOf('/home/j/Documents/Personal/moss-lane/x.py', null), 'moss-lane');
  assert.equal(repoOf('C:\\work\\proj\\src\\a.ts', 'C:\\work\\proj'), 'proj');
  assert.equal(repoOf('/srv/app/a.ts', '/srv/app/'), 'app');
  assert.equal(repoOf('/elsewhere/a.ts', '/srv/app'), 'Other');
  const r = buildRecap(session(), [
    ev('Edit', { file_path: '/h/Personal/a/x.ts', old_string: '1', new_string: '2' }),
    ev('Edit', { file_path: '/h/Personal/b/y.ts', old_string: '1', new_string: '2' }),
    ev('Edit', { file_path: '/h/Personal/a/z.ts', old_string: '1', new_string: '2' }),
  ]);
  assert.deepEqual(r.repos.map((g) => [g.repo, g.files.length]).sort(), [['a', 2], ['b', 1]]);
});

test('agents and still open', () => {
  const r = buildRecap(session({ subagents: { a1: sub('a1'), a2: sub('a2', { status: 'working', ended: null, last_seen: '2026-11-01T00:10:00Z' }) } }),
    [ev('Edit', { file_path: '/h/Personal/a/x.ts', old_string: '1', new_string: '2' }, { event: 'PostToolUseFailure', tool_use_id: 'f1' })],
    Date.parse('2026-11-01T00:10:00Z'));
  assert.equal(r.agents.length, 2);
  assert.equal(r.agents[0].reason, 'bounded build');
  assert.ok(r.open.some((o) => /still running/.test(o)));
  assert.ok(r.open.some((o) => /1 failed edit to x\.ts/.test(o)));
  assert.equal(r.fileCount, 0);
});

test('recapMark holds for a copied session and moves when this chat or a worker changes', () => {
  const s = session({ subagents: { a: sub('a', { status: 'working', ended: null }) } });
  assert.equal(recapMark(structuredClone(s)), recapMark(s));
  assert.notEqual(recapMark({ ...s, last_seen: '2026-11-01T00:11:00Z' }), recapMark(s));
  assert.notEqual(recapMark({ ...s, subagents: { a: { ...s.subagents.a, status: 'done' } } }), recapMark(s));
});

test('the recap card rebuilds on the chat mark, not on every new session object', () => {
  const src = readFileSync(new URL('./ChatRecap.tsx', import.meta.url), 'utf8');
  assert.match(src, /buildRecap\(session, events, now\) : null\), \[mark, events\]\);/);
});

test('recapMark moves when a running worker goes quiet with no new event', () => {
  const s = session({ status: 'working', subagents: { a: sub('a', { status: 'working', ended: null, last_seen: '2026-11-01T00:10:00Z' }) } });
  const t = Date.parse('2026-11-01T00:10:00Z');
  assert.equal(recapMark(s, t + 60_000), recapMark(s, t + 90_000));
  assert.notEqual(recapMark(s, t + 60_000), recapMark(s, t + 121_000));
  assert.equal(buildRecap(s, [], t + 60_000).agents.find((a) => a.id === 'a').status, 'running');
  assert.equal(buildRecap(s, [], t + 121_000).agents.find((a) => a.id === 'a').status, 'quiet');
});

test('the recap card keeps a clock so a quiet worker shows without a new event', () => {
  const src = readFileSync(new URL('./ChatRecap.tsx', import.meta.url), 'utf8');
  assert.match(src, /setInterval\(\(\) => \{ if \(!document\.hidden\) setNow\(Date\.now\(\)\); \}, /);
  assert.match(src, /const mark = recapMark\(session, now\);/);
});

test('a finished chat that wrote a file via Write shows recap file count', () => {
  const write = (phase, extra = {}) => ({
    ts: `2026-11-13T12:00:${phase === 'PreToolUse' ? '01' : '02'}Z`,
    event: phase,
    tool_name: 'Write',
    tool_use_id: 'toolu_write1',
    ...(phase === 'PreToolUse' ? { tool_input: { file_path: 'C:\\work\\proj\\r2a1-note.txt', content: 'ACACIA' } } : { tool_response: { type: 'create', filePath: 'C:\\work\\proj\\r2a1-note.txt' } }),
    ...extra,
  });
  const r = buildRecap(session({ cwd: 'C:\\work\\proj' }), [write('PreToolUse'), write('PostToolUse')], Date.parse('2026-11-13T12:05:00Z'));
  assert.equal(r.fileCount, 1);
  assert.equal(r.docs[0]?.name, 'r2a1-note.txt');
});
