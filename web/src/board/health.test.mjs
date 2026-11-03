import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBoard, summarize, stages } from './health.ts';
import { defaultCfg } from './boardCfg.ts';

const TODAY = '2026-11-03';
let n = 0;
const card = (title, fields = {}, due = null, checked = false) => ({
  id: `c${++n}`,
  checked,
  text: [title + (due ? ` @{${due}}` : ''), ...Object.entries(fields).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}:: ${v}`)].join('\n'),
});
const list = (id, title, cards, complete = false) => ({ id, title, complete, cards });
const mk = (lists) => ({ frontmatter: '', lists, archive: null, settings: null, eol: '\n', bom: false });
const cfg = () => ({ ...defaultCfg(), nextUp: ['Next'], active: ['Doing'], ownerCeiling: 2 });
const full = { owner: 'Ann', size: 3, start: '2026-11-01', acceptance: 'ok', updated: '2026-11-03' };
const by = (issues, group) => issues.filter((i) => i.group === group);

test('stages uses cfg titles, then guesses by title', () => {
  const b = mk([list('a', 'Inbox', []), list('b', 'Next', []), list('c', 'Doing', [])]);
  const s = stages(b, cfg());
  assert.equal(s.intake, 'a');
  assert.deepEqual([...s.nextUp], ['b']);
  assert.deepEqual([...s.active], ['c']);
  const g = stages(b, { ...cfg(), nextUp: [], active: [] });
  assert.deepEqual([...g.nextUp], ['b']);
  assert.deepEqual([...g.active], ['c']);
});

test('missing owner counts only past intake', () => {
  const b = mk([list('a', 'Inbox', [card('x')]), list('b', 'Next', [card('y', { updated: TODAY })]), list('d', 'Done', [card('z')], true)]);
  const o = by(checkBoard(b, cfg(), TODAY), 'owner');
  assert.equal(o.length, 1);
  assert.equal(o[0].title, 'y');
});

test('ready gaps in next-up and active only', () => {
  const b = mk([list('a', 'Inbox', [card('i')]), list('b', 'Next', [card('n', { owner: 'Ann' })]), list('c', 'Doing', [card('ok', full, '2026-11-09')])]);
  const g = by(checkBoard(b, cfg(), TODAY), 'gaps');
  assert.equal(g.length, 1);
  assert.match(g[0].reason, /Due date/);
  assert.match(g[0].reason, /Size/);
});

test('slips: due, start passed, baseline drift', () => {
  const b = mk([
    list('a', 'Inbox', []),
    list('b', 'Next', [card('late start', { ...full, start: '2026-11-01' }, '2026-11-20'), card('future start', { ...full, start: '2026-11-04' }, '2026-11-20')]),
    list('c', 'Doing', [
      card('due today', full, TODAY),
      card('overdue', full, '2026-11-01'),
      card('done late', full, '2026-11-01', true),
      card('drift', { ...full, 'baseline-due': '2026-11-10' }, '2026-11-14'),
    ]),
  ]);
  const s = by(checkBoard(b, cfg(), TODAY), 'slips');
  const r = (t) => s.filter((i) => i.title === t).map((i) => i.reason);
  assert.deepEqual(r('due today'), ['Due today']);
  assert.deepEqual(r('overdue'), ['Due 2 days ago']);
  assert.deepEqual(r('late start'), ['Start date passed 2 days ago']);
  assert.deepEqual(r('future start'), []);
  assert.deepEqual(r('done late'), []);
  assert.deepEqual(r('drift'), ['Due 4 days after baseline']);
});

test('stale thresholds and missing stamp', () => {
  const b = mk([
    list('a', 'Inbox', [card('intake 13', { updated: '2026-10-21' }), card('intake 14', { updated: '2026-10-20' }), card('intake none')]),
    list('b', 'Next', [card('next 6', { ...full, updated: '2026-10-28' }), card('next 7', { ...full, updated: '2026-10-27' })]),
    list('c', 'Doing', [card('doing none', { ...full, updated: undefined })]),
    list('d', 'Later', [card('later none')]),
  ]);
  const t = by(checkBoard(b, cfg(), TODAY), 'stale').map((i) => i.title).sort();
  assert.deepEqual(t, ['doing none', 'intake 14', 'intake none', 'next 7']);
});

test('paused rules', () => {
  const blocked = (extra) => card('b', { owner: 'Ann', updated: TODAY, blocked: 'yes', ...extra });
  const run = (c) => by(checkBoard(mk([list('a', 'Inbox', []), list('d', 'Later', [c])]), cfg(), TODAY), 'paused').map((i) => i.reason);
  assert.deepEqual(run(blocked({ 'blocked-reason': 'waiting', 'next-review': '2026-11-10' })), []);
  assert.deepEqual(run(blocked({ 'blocked-reason': 'waiting', 'next-review': TODAY })), []);
  assert.deepEqual(run(blocked({ 'blocked-reason': 'waiting' })), ['Blocked without a next review date']);
  assert.deepEqual(run(blocked({ 'next-review': '2026-11-05' })), ['Blocked without a reason']);
  assert.match(run(blocked({ 'blocked-reason': 'w', 'next-review': '2026-11-01' }))[0], /passed 2 days ago/);
  assert.match(run(blocked({ 'blocked-reason': 'w', 'next-review': '2026-11-11' }))[0], /8 days out/);
  assert.deepEqual(run(card('nb', { owner: 'Ann', updated: TODAY })), []);
});

test('checked cards in an open list; none in a complete list', () => {
  const b = mk([list('a', 'Inbox', []), list('b', 'Doing', [card('x', full, null, true)]), list('d', 'Done', [card('y', full, null, true)], true)]);
  const d = by(checkBoard(b, cfg(), TODAY), 'done');
  assert.deepEqual(d.map((i) => i.title), ['x']);
});

test('owner over WIP flags every card of that owner', () => {
  const mine = (t) => card(t, { ...full, owner: 'Ann' }, '2026-11-20');
  const b = mk([list('a', 'Inbox', []), list('c', 'Doing', [mine('1'), mine('2'), mine('3'), card('4', { ...full, owner: 'Bo' }, '2026-11-20')])]);
  const w = by(checkBoard(b, cfg(), TODAY), 'wip');
  assert.deepEqual(w.map((i) => i.title), ['1', '2', '3']);
  assert.match(w[0].reason, /3 active cards, limit 2/);
});

test('duplicates need same client and similar title', () => {
  const b = mk([list('a', 'Inbox', [
    card('Update the login page', { client: 'Acme' }),
    card('update login page', { client: 'acme' }),
    card('Update the login page', { client: 'Other' }),
    card('Billing export', { client: 'Acme' }),
    card('No client one'),
    card('No client one'),
  ])]);
  const d = by(checkBoard(b, cfg(), TODAY), 'dupes');
  assert.equal(d.length, 1);
  assert.equal(d[0].title, 'update login page');
});

test('summarize', () => {
  const b = mk([
    list('a', 'Inbox', [card('i')]),
    list('c', 'Doing', [card('ok', { ...full, size: 5 }, '2026-11-09'), card('gap', { owner: 'Ann', size: 2 }, '2026-10-30'), card('chk', full, null, true)]),
    list('d', 'Done', [card('z')], true),
  ]);
  assert.deepEqual(summarize(b, cfg(), TODAY), { open: 3, points: 7, overdue: 1, accuracy: 50 });
  assert.equal(summarize(mk([list('a', 'Inbox', [])]), cfg(), TODAY).accuracy, null);
});
