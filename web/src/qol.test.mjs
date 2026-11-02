import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changes, inQuietHours, snapshot, DEFAULT_NOTIFY } from './qol/notify.ts';
import { markFilter, normTag, withMarkTitles } from './qol/chatMarks.ts';
import { pickRow } from './qol/search.ts';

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
