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
