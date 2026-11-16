import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changes, inQuietHours, snapshot, DEFAULT_NOTIFY } from './qol/notify.ts';
import { markFilter, normTag, withMarkTitles } from './qol/chatMarks.ts';
import { matchSnippet, pickRow } from './qol/search.ts';

const at = (hh, mm = 0) => new Date(2026, 10, 2, hh, mm);

test('quiet hours wrap past midnight and are off unless enabled', () => {
  const p = { ...DEFAULT_NOTIFY, quiet: true, quietFrom: '22:00', quietTo: '07:00' };
  assert.equal(inQuietHours(p, at(23)), true);
  assert.equal(inQuietHours(p, at(3)), true);
  assert.equal(inQuietHours(p, at(7)), false);
  assert.equal(inQuietHours(p, at(12)), false);
  assert.equal(inQuietHours({ ...p, quietFrom: '09:00', quietTo: '17:00' }, at(12)), true);
  assert.equal(inQuietHours({ ...p, quiet: false }, at(23)), false);
});

const session = (key, status, subs = {}) => ({ key, status, waiting_reason: status === 'waiting' ? 'Allow Bash?' : null, ask: 'Fix it', host: 'MAIN-PC', subagents: subs });

test('changes report waiting, finished and agent returns, and ignore new chats', () => {
  const before = snapshot({ sessions: { a: session('a', 'working'), b: session('b', 'working', { x: { agent_id: 'x', status: 'running' } }) } });
  const after = { sessions: {
    a: session('a', 'waiting'),
    b: session('b', 'idle', { x: { agent_id: 'x', status: 'done', description: 'Review' } }),
    c: session('c', 'waiting'),
  } };
  assert.deepEqual(changes(before, after).map((c) => `${c.key}:${c.kind}:${c.detail}`), ['a:waiting:Allow Bash?', 'b:finished:', 'b:agent:Review']);
});

test('chat marks: tag names, starred and tag filters, hand titles win', () => {
  assert.equal(normTag('  #Night Run '), 'night-run');
  const rows = [{ key: 'a' }, { key: 'b' }];
  const marks = { a: { starred: true, tags: ['ui'] }, b: { title: 'Mine' } };
  assert.deepEqual(markFilter('starred', rows, marks).map((r) => r.key), ['a']);
  assert.deepEqual(markFilter('tag:ui', rows, marks).map((r) => r.key), ['a']);
  assert.equal(markFilter('all', rows, marks), null);
  assert.deepEqual(withMarkTitles({ b: 'Generated' }, marks), { b: 'Mine' });
  const same = { b: 'Mine' };
  assert.equal(withMarkTitles(same, marks), same);
});

test('jump picks the matching message nearest the hit time and never an unrelated one', () => {
  const rows = [
    { key: '1', ts: '2026-11-02T01:00:00Z', text: 'the obsidian link' },
    { key: '2', ts: '2026-11-02T03:00:00Z', text: 'Obsidian LINK again' },
    { key: '3', ts: '2026-11-02T02:59:00Z', text: 'nothing here' },
  ];
  assert.equal(pickRow(rows, { sessionKey: 's', ts: '2026-11-02T02:58:00Z', q: 'obsidian link' })?.key, '2');
  assert.equal(pickRow(rows, { sessionKey: 's', ts: '2026-11-02T02:58:00Z', q: 'missing' }), undefined);
});

test('export: markdown keeps turns and tools in order, summary names ask, latest reply, agents and files', async () => {
  const { chatMarkdown, chatSummary, filesChanged, fileName } = await import('./qol/exportChat.ts');
  const rows = [
    { kind: 'message', key: '1', text: 'Fix the login bug', mine: true },
    { kind: 'tools', key: '2', steps: [
      { name: 'Bash', input: { command: 'npm test' }, output: 'ok' },
      { name: 'Edit', input: { file_path: 'C:/repo/src/login.ts' }, output: '' },
      { name: 'Edit', input: { file_path: 'C:/repo/src/login.ts' }, output: '' },
      { name: 'Write', input: { file_path: 'C:/repo/src/broken.ts' }, output: 'x', isError: true },
    ] },
    { kind: 'dispatch', key: '3', agentType: 'codex', task: 'Review login', reason: 'second opinion' },
    { kind: 'message', key: '4', text: 'Fixed it. Tests pass.', mine: false },
  ];
  const meta = { title: 'Login fix', host: 'MAIN-PC', cwd: 'C:/repo', branch: 'main', tokens: 12000, cost: 0.5, estimated: true };
  const md = chatMarkdown(meta, rows);
  assert.match(md, /^# Login fix\n/);
  assert.ok(md.indexOf('## You') < md.indexOf('- Ran `npm test`') && md.indexOf('- Sent codex: Review login (second opinion)') < md.indexOf('## Assistant'));
  assert.match(md, /Edited `C:\/repo\/src\/login\.ts`/);
  assert.match(md, /Usage: 12k tokens, about \$0\.50/);
  assert.deepEqual(filesChanged(rows), ['C:/repo/src/login.ts']);
  const sum = chatSummary(meta, rows);
  assert.match(sum, /Asked: Fix the login bug/);
  assert.match(sum, /Latest: Fixed it\. Tests pass\./);
  assert.match(sum, /Agents: 1 \(codex\)/);
  assert.match(sum, /Files changed: `login\.ts`/);
  assert.equal(fileName('Fix: the Login bug!', new Date('2026-11-02T05:00:00Z')), '2026-11-02-fix-the-login-bug.md');
});

test('slash prompts: only a lone /word opens the menu, names are slugs, prefix matches come first', async () => {
  const { matchPrompts, slashName, slashQuery } = await import('./qol/prompts.ts');
  assert.equal(slashQuery('/'), '');
  assert.equal(slashQuery('/rev'), 'rev');
  assert.equal(slashQuery('/rev now'), null);
  assert.equal(slashQuery('see /rev'), null);
  assert.equal(slashName(' /Code Review! '), 'code-review');
  const list = [{ id: '1', name: 'preview', body: 'x' }, { id: '2', name: 'review', body: 'y' }, { id: '3', name: 'tests', body: 'review the tests' }];
  assert.deepEqual(matchPrompts(list, 'rev').map((p) => p.name), ['review', 'preview', 'tests']);
  assert.equal(matchPrompts(list, '').length, 3);
});

test('export closes a code fence a message left open', async () => {
  const { chatMarkdown } = await import('./qol/exportChat.ts');
  const md = chatMarkdown({ title: 't', host: 'h' }, [
    { kind: 'message', key: '1', text: 'Here:\n```js\nconst a = 1;', mine: false },
    { kind: 'message', key: '2', text: 'next', mine: true },
  ]);
  assert.ok(md.indexOf('const a = 1;\n```') > 0 && md.indexOf('## You') > md.indexOf('const a = 1;\n```'));
});

test('a subagent that starts waiting notifies even while its parent reads as working', () => {
  const before = snapshot({ sessions: { a: session('a', 'working', { x: { agent_id: 'x', status: 'running' } }) } });
  const after = { sessions: { a: session('a', 'working', { x: { agent_id: 'x', status: 'waiting', agent_type: 'codex' } }) } };
  assert.deepEqual(changes(before, after).map((c) => `${c.kind}:${c.detail}`), ['waiting:codex needs you']);
});

test('file changes: Post replaces Pre, failures stay marked, MultiEdit splits, cut-off input still finds the path', async () => {
  const { collectChanges, lineDiff } = await import('./qol/fileChanges.ts');
  const events = [
    { ts: '1', event: 'PreToolUse', tool_name: 'Edit', tool_use_id: 'e1', tool_input: { file_path: String.raw`C:\r\a.ts`, old_string: 'x\ny', new_string: 'x\nz' } },
    { ts: '2', event: 'PostToolUse', tool_name: 'Edit', tool_use_id: 'e1', tool_input: { file_path: String.raw`C:\r\a.ts`, old_string: 'x\ny', new_string: 'x\nz' } },
    { ts: '3', event: 'PostToolUseFailure', tool_name: 'Edit', tool_use_id: 'e2', tool_input: { file_path: 'C:/r/a.ts', old_string: 'q', new_string: 'w' } },
    { ts: '4', event: 'PostToolUse', tool_name: 'MultiEdit', tool_use_id: 'm1', agent_type: 'codex', tool_input: { file_path: 'C:/r/b.ts', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'd' }] } },
    { ts: '5', event: 'PostToolUse', tool_name: 'Write', tool_use_id: 'w1', tool_response: { type: 'create' }, tool_input: { _truncated: true, text: '{"file_path":"C:\\r\\c.md","content":"line one\nline tw' } },
    { ts: '7', event: 'PostToolUse', tool_name: 'Write', tool_use_id: 'w2', tool_response: { type: 'update' }, tool_input: { file_path: 'C:/r/d.md', content: 'a\nb' } },
    { ts: '6', event: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'b1', tool_input: { command: 'ls' } },
  ];
  const files = collectChanges(events);
  assert.deepEqual(files.map((f) => f.path), ['C:/r/d.md', 'C:/r/c.md', 'C:/r/b.ts', 'C:/r/a.ts']);
  const d = files[0];
  assert.deepEqual([d.created, d.added, d.removed, d.edits[0].known], [false, 0, 0, false]);
  const a = files.find((f) => f.path === 'C:/r/a.ts');
  assert.equal(a.edits.length, 2);
  assert.deepEqual([a.added, a.removed], [1, 1]);
  assert.equal(a.edits[1].failed, true);
  assert.equal(files.find((f) => f.path === 'C:/r/b.ts').edits.length, 2);
  const c = files.find((f) => f.path === 'C:/r/c.md');
  assert.equal(c.created, true);
  assert.equal(c.edits[0].truncated, true);
  assert.equal(c.edits[0].new, 'line one\nline tw');
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nB\nc').map((l) => l.type + l.text), ['samea', 'delb', 'addB', 'samec']);
  const long = Array.from({ length: 20 }, (_, i) => `l${i}`).join('\n');
  const folded = lineDiff(long, long.replace('l10', 'X'));
  assert.ok(folded.filter((l) => l.type === 'gap').length === 2 && folded.length < 12);
});

test('marks move from a live key to the hook key and merge', async () => {
  globalThis.localStorage ??= { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = v; } };
  const { getMarks, moveMark, setMark } = await import('./qol/chatMarks.ts');
  setMark('live:1', { starred: true, tags: ['ui'] });
  setMark('MAIN-PC:s', { tags: ['api'], title: 'Kept' });
  moveMark('live:1', 'MAIN-PC:s');
  assert.equal(getMarks()['live:1'], undefined);
  assert.deepEqual(getMarks()['MAIN-PC:s'].tags, ['api', 'ui']);
  assert.equal(getMarks()['MAIN-PC:s'].starred, true);
  assert.equal(getMarks()['MAIN-PC:s'].title, 'Kept');
});

test('unread: only stopped chats newer than the last look or the first-run baseline', async () => {
  const { isUnread, markSeen, markUnread } = await import('./qol/unread.ts');
  const s = { since: 100, at: { a: 500 } };
  assert.equal(isUnread(s, 'a', 600, 'idle'), true);
  assert.equal(isUnread(s, 'a', 400, 'idle'), false);
  assert.equal(isUnread(s, 'a', 600, 'working'), false);
  assert.equal(isUnread(s, 'b', 50, 'waiting'), false, 'older than the baseline');
  assert.equal(isUnread(s, 'b', 150, 'waiting'), true);
});

test('markUnread clears the saved read time for one chat', async () => {
  const { markSeen, markUnread, isUnread } = await import('./qol/unread.ts');
  markSeen('ux', 1000);
  markUnread('ux');
  const raw = JSON.parse(localStorage.getItem('canopy.seen'));
  assert.equal(raw.unread.ux, true);
  assert.equal(isUnread(raw, 'ux', 500, 'idle'), true);
});

test('markUnread on a never-opened chat persists and mark read clears it', async () => {
  const { markUnread, markSeen, isUnread } = await import('./qol/unread.ts');
  markUnread('cold');
  const raw = JSON.parse(localStorage.getItem('canopy.seen'));
  assert.equal(isUnread(raw, 'cold', 50, 'idle'), true);
  markSeen('cold', 50);
  assert.equal(JSON.parse(localStorage.getItem('canopy.seen')).unread?.cold, undefined);
});

test('markSeen clears explicit unread even when read time is already newer', async () => {
  const { markSeen, markUnread } = await import('./qol/unread.ts');
  markSeen('hot', 2000);
  markUnread('hot');
  markSeen('hot', 100);
  assert.equal(JSON.parse(localStorage.getItem('canopy.seen')).unread?.hot, undefined);
});

test('markAllSeen and moveSeen carry or clear the unread map', async () => {
  const { markUnread, markAllSeen, moveSeen } = await import('./qol/unread.ts');
  markUnread('bulk-a');
  markUnread('bulk-b');
  markAllSeen({ 'bulk-a': 1, 'bulk-b': 2 });
  const afterAll = JSON.parse(localStorage.getItem('canopy.seen'));
  assert.equal(afterAll.unread?.['bulk-a'], undefined);
  assert.equal(afterAll.unread?.['bulk-b'], undefined);
  markUnread('live:mv');
  moveSeen('live:mv', 'MAIN-PC:mv');
  const unread = JSON.parse(localStorage.getItem('canopy.seen')).unread ?? {};
  assert.equal(unread['MAIN-PC:mv'], true);
  assert.equal(unread['live:mv'], undefined);
});

test('budget warns once at 80% and once at 100%, highest first when both are crossed', async () => {
  const { nextWarning } = await import('./qol/budget.ts');
  assert.equal(nextWarning(7, 10, []), null);
  assert.equal(nextWarning(8, 10, []), 0.8);
  assert.equal(nextWarning(9, 10, [0.8]), null);
  assert.equal(nextWarning(10, 10, [0.8]), 1);
  assert.equal(nextWarning(12, 10, []), 1);
  assert.equal(nextWarning(12, 10, [0.8, 1]), null);
});

test('mentionAt finds the @word right before the caret only', async () => {
  const { mentionAt } = await import('./qol/mention.ts');
  assert.deepEqual(mentionAt('look at @src/ap', 15), { start: 8, query: 'src/ap' });
  assert.deepEqual(mentionAt('@', 1), { start: 0, query: '' });
  assert.equal(mentionAt('mail me@example.com', 19), null);
  assert.equal(mentionAt('look at @src now', 16), null);
});

test('away digest counts a turn that started and ended while away', async () => {
  const { awayChanges, look } = await import('./qol/away.ts');
  const before = look({ sessions: { a: { key: 'a', last_seen: '01', status: 'idle', subagents: {} }, b: { key: 'b', last_seen: '01', status: 'idle', subagents: {} } } });
  const after = { sessions: {
    a: { key: 'a', last_seen: '05', status: 'idle', subagents: { x: { agent_id: 'x', status: 'done', description: 'Review' } } },
    b: { key: 'b', last_seen: '01', status: 'idle', subagents: {} },
    c: { key: 'c', last_seen: '04', status: 'waiting', waiting_reason: 'Allow Bash?', subagents: {} },
  } };
  assert.deepEqual(awayChanges(before, after).map((c) => `${c.key}:${c.kind}`), ['a:finished', 'a:agent', 'c:waiting']);
  // A worker event moves last_seen, but the chat itself did nothing new.
  const quiet = look({ sessions: { e: { key: 'e', last_seen: '05', status: 'idle', trail: [{ ts: '03', kind: 'say' }], subagents: { z: { agent_id: 'z', status: 'running' } } } } });
  assert.deepEqual(awayChanges(quiet, { sessions: { e: { key: 'e', last_seen: '07', status: 'idle', trail: [{ ts: '03', kind: 'say' }, { ts: '07', kind: 'end', agent_id: 'z' }], subagents: { z: { agent_id: 'z', status: 'done' } } } } }).map((c) => c.kind), ['agent']);
  const late = look({ sessions: { d: { key: 'd', last_seen: '09', status: 'idle', subagents: { y: { agent_id: 'y', status: 'running' } } } } });
  assert.deepEqual(awayChanges(late, { sessions: { d: { key: 'd', last_seen: '09', status: 'idle', subagents: { y: { agent_id: 'y', status: 'done' } } } } }).map((c) => c.kind), ['agent']);
});

test('runaway: spend inside a ten-minute window, old samples dropped', async () => {
  const { runaway } = await import('./qol/runaway.ts');
  const s = new Map();
  const m = 60_000;
  assert.deepEqual(runaway(s, { a: 1 }, 0, 5), []);
  assert.deepEqual(runaway(s, { a: 4 }, 5 * m, 5), []);
  assert.deepEqual(runaway(s, { a: 7 }, 9 * m, 5), [{ key: 'a', spent: 6 }]);
  assert.deepEqual(runaway(s, { a: 8 }, 16 * m, 5), [], 'the first sample left the window');
  assert.deepEqual(runaway(s, { a: 0 }, 17 * m, 5), [], 'a reset starts a new baseline');
  assert.deepEqual(runaway(s, { a: 6 }, 18 * m, 5), [{ key: 'a', spent: 6 }]);
  runaway(s, {}, 40 * m, 5);
  assert.equal(s.size, 0, 'stopped chats age out of the map');
});

test('matchSnippet shows the words around a term the title does not show', () => {
  const body = 'Read NIGHT-LANE-board.md and run a read-only\n pass on the Obsidian Kanban view for the board lane.';
  const s = matchSnippet('persona complainer', body, ['obsidian']);
  assert.equal(s.text.slice(s.match[0], s.match[1]), 'Obsidian');
  assert.ok(s.text.includes('read-only pass'));
  assert.equal(matchSnippet('Obsidian persona', body, ['obsidian']), null);
  assert.equal(matchSnippet('persona', body, ['vault']), null);
  const long = `${'word '.repeat(40)}target ${'tail '.repeat(40)}`;
  const t = matchSnippet('x', long, ['target']);
  assert.ok(t.text.startsWith('…') && t.text.endsWith('…'));
  assert.equal(t.text.slice(t.match[0], t.match[1]), 'target');
  // A path with no spaces before the term still keeps the mark near the start.
  const path = matchSnippet('x', `${'segment/'.repeat(30)}needle in a path`, ['needle']);
  assert.ok(path.match[0] <= 41);
  assert.equal(path.text.slice(...path.match), 'needle');
  // Offsets stay on the original text when lowercasing changes its length.
  const dotted = matchSnippet('x', 'İstanbul İzmir target here', ['target']);
  assert.equal(dotted.text.slice(...dotted.match), 'target');
  assert.equal(matchSnippet('x', 'a (b) c', ['(b)']).text, 'a (b) c');
});
