import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPlacement, applyView, cardMatches, colKey, dropPatch } from './view.ts';
import { defaultCfg, defaultView } from './boardCfg.ts';

const TODAY = '2026-11-03';
let n = 0;
const card = (title, fields = {}, due = null, checked = false) => ({
  id: `c${++n}`,
  checked,
  text: [title + (due ? ` @{${due}}` : ''), ...Object.entries(fields).map(([k, v]) => `${k}:: ${v}`)].join('\n'),
});
const list = (id, title, cards, complete = false) => ({ id, title, complete, cards });
const mk = (lists) => ({ frontmatter: '', lists, archive: null, settings: null, eol: '\n', bom: false });
const cfg = () => ({ ...defaultCfg(), people: [{ name: 'Ann', color: 'blue' }, { name: 'Bo', color: 'green' }], me: 'Ann', listColors: { Doing: 'teal' } });
const view = (o = {}) => ({ ...defaultView('t'), ...o, filters: { ...defaultView().filters, ...(o.filters ?? {}) } });

const board = () => mk([
  list('a', 'Inbox', [
    card('one', { owner: 'Ann', priority: 'Low', size: 2, updated: '2026-10-01' }, '2026-11-09'),
    card('two', { owner: 'Bo', priority: 'Urgent', size: 3, updated: '2026-11-02' }, '2026-11-05'),
  ]),
  list('b', 'Doing', [
    card('three', { owner: 'Ann', 'second-owner': 'Bo', priority: 'High', client: 'Acme', blocked: 'yes', updated: '2026-11-01' }, '2026-11-01'),
    card('four', { priority: 'Normal', size: 1 }),
    card('five', { owner: 'Zed', priority: 'Urgent' }),
  ]),
]);
const titles = (col) => col.cards.map((c) => c.text.split('\n')[0].replace(/ @.*/, ''));

test('status columns in list order with color and points', () => {
  const lanes = applyView(board(), cfg(), view(), TODAY);
  assert.equal(lanes.length, 1);
  assert.equal(lanes[0].key, '');
  assert.deepEqual(lanes[0].cols.map((c) => c.key), ['a', 'b']);
  assert.equal(lanes[0].cols[0].points, 5);
  assert.equal(lanes[0].cols[1].color, 'teal');
  assert.equal(lanes[0].cols[0].listId, 'a');
  assert.deepEqual(titles(lanes[0].cols[0]), ['one', 'two']);
});

test('group by owner: people order, other values, then No owner', () => {
  const [lane] = applyView(board(), cfg(), view({ groupBy: 'owner' }), TODAY);
  assert.deepEqual(lane.cols.map((c) => c.key), ['owner:Ann', 'owner:Bo', 'owner:Zed', 'owner:']);
  assert.equal(lane.cols[3].title, 'No owner');
  assert.equal(lane.cols[0].color, 'blue');
  assert.equal(lane.cols[0].listId, null);
  assert.deepEqual(titles(lane.cols[0]), ['one', 'three']);
  assert.deepEqual(titles(lane.cols[3]), ['four']);
});

test('group by priority follows option order', () => {
  const [lane] = applyView(board(), cfg(), view({ groupBy: 'priority' }), TODAY);
  assert.deepEqual(lane.cols.map((c) => c.key), ['priority:Urgent', 'priority:High', 'priority:Normal', 'priority:Low', 'priority:']);
  assert.deepEqual(titles(lane.cols[0]), ['two', 'five']);
});

test('swimlanes by owner: one lane per owner with cards, status columns inside', () => {
  const lanes = applyView(board(), cfg(), view({ swimlane: 'owner' }), TODAY);
  assert.deepEqual(lanes.map((l) => l.key), ['owner:Ann', 'owner:Bo', 'owner:Zed', 'owner:']);
  assert.deepEqual(lanes[0].cols.map((c) => titles(c)), [['one'], ['three']]);
  assert.deepEqual(lanes[3].cols.map((c) => titles(c)), [[], ['four']]);
  assert.equal(lanes[0].title, 'Ann');
});

test('filters: AND across kinds, OR within a kind', () => {
  const b = board();
  const run = (filters, extra = {}) => applyView(b, cfg(), view({ filters, ...extra }), TODAY)[0].cols.flatMap(titles);
  assert.deepEqual(run({ owner: ['Ann', 'Bo'] }), ['one', 'two', 'three']);
  assert.deepEqual(run({ owner: ['Ann', 'Bo'], priority: ['Urgent', 'High'] }), ['two', 'three']);
  assert.deepEqual(run({ blocked: true }), ['three']);
  assert.deepEqual(run({ client: ['Acme'] }), ['three']);
  assert.deepEqual(run({ overdue: true }), ['three']);
  assert.deepEqual(run({ gaps: true }), ['one', 'two', 'three', 'four', 'five']);
  assert.deepEqual(run({}, { me: true }), ['one', 'three']);
});

test('gaps filter drops complete cards; overdue ignores checked and complete lists', () => {
  const full = { owner: 'Ann', size: 1, start: '2026-11-01', acceptance: 'x' };
  const b = mk([list('a', 'Inbox', [card('ready', full, '2026-11-09'), card('gappy', full)]), list('d', 'Done', [card('old', full, '2026-10-01', true)], true)]);
  const c = cfg();
  const v = view({ filters: { gaps: true } });
  assert.deepEqual(b.lists[0].cards.map((k) => cardMatches(k, 'a', b, c, v, TODAY)), [false, true]);
  const o = view({ filters: { overdue: true } });
  assert.equal(cardMatches(b.lists[1].cards[0], 'd', b, c, o, TODAY), false);
});

test('keep predicate narrows cards', () => {
  const [lane] = applyView(board(), cfg(), view(), TODAY, (c) => c.text.startsWith('t'));
  assert.deepEqual(lane.cols.flatMap(titles), ['two', 'three']);
});

test('sort by due: ascending, nulls last', () => {
  const [lane] = applyView(board(), cfg(), view({ groupBy: 'owner', sort: 'due' }), TODAY);
  assert.deepEqual(titles(lane.cols[0]), ['three', 'one']);
  const [all] = applyView(board(), cfg(), view({ groupBy: 'client', sort: 'due' }), TODAY);
  assert.deepEqual(titles(all.cols.find((c) => c.key === 'client:')), ['two', 'one', 'four', 'five']);
});

test('sort by priority uses option order, unknown last; stable', () => {
  const [lane] = applyView(board(), cfg(), view({ groupBy: 'client', sort: 'priority' }), TODAY);
  const noClient = lane.cols.find((c) => c.key === 'client:');
  assert.deepEqual(titles(noClient), ['two', 'five', 'four', 'one']);
});

test('sort by updated: newest first, no stamp last', () => {
  const [lane] = applyView(board(), cfg(), view({ groupBy: 'client', sort: 'updated' }), TODAY);
  assert.deepEqual(titles(lane.cols.find((c) => c.key === 'client:')), ['two', 'one', 'four', 'five']);
});

test('colKey', () => {
  assert.equal(colKey('owner', 'Ann'), 'owner:Ann');
});

test('dropPatch by status, by field, and with swimlane', () => {
  const col = { key: 'b', title: 'Doing', listId: 'b', color: null, cards: [], points: 0 };
  assert.deepEqual(dropPatch(view(), col, { key: '', title: '', cols: [] }), { listId: 'b', set: {} });
  const oc = { ...col, key: 'owner:Bo', listId: null };
  assert.deepEqual(dropPatch(view({ groupBy: 'owner' }), oc, { key: '', title: '', cols: [] }), { listId: null, set: { owner: 'Bo' } });
  const none = { ...col, key: 'priority:', listId: null };
  assert.deepEqual(dropPatch(view({ groupBy: 'priority' }), none, { key: '', title: '', cols: [] }), { listId: null, set: { priority: null } });
  assert.deepEqual(dropPatch(view({ swimlane: 'owner' }), col, { key: 'owner:Ann', title: 'Ann', cols: [] }), { listId: 'b', set: { owner: 'Ann' } });
  assert.deepEqual(dropPatch(view({ groupBy: 'client', swimlane: 'owner' }), { ...col, key: 'client:Acme', listId: null }, { key: 'owner:', title: 'No owner', cols: [] }), { listId: null, set: { client: 'Acme', owner: null } });
});

test('a blank option still being named makes no second No priority column', () => {
  const c = { ...cfg(), options: { ...cfg().options, priority: [...cfg().options.priority, { name: '', color: 'gray' }] } };
  const [lane] = applyView(board(), c, view({ groupBy: 'priority' }), TODAY);
  const keys = lane.cols.map((x) => x.key);
  assert.equal(keys.length, new Set(keys).size);
  assert.equal(lane.cols.filter((x) => x.title === 'No priority').length, 1);
});

test('a card added in a grouped column lands in a real list with the column and lane values set', () => {
  const b = board();
  const lane0 = { key: '', title: '', cols: [] };
  const col = { key: 'b', title: 'Doing', listId: 'b', color: null, cards: [], points: 0 };
  assert.deepEqual(addPlacement(b, view(), col, lane0, 'new'), { listId: 'b', text: 'new' });
  const bo = { ...col, key: 'owner:Bo', listId: null };
  assert.deepEqual(addPlacement(b, view({ groupBy: 'owner' }), bo, lane0, 'new'), { listId: b.lists[0].id, text: 'new\nowner:: Bo' });
  assert.deepEqual(addPlacement(b, view({ groupBy: 'owner', swimlane: 'status' }), bo, { key: 'b', title: 'Doing', cols: [] }, 'new'), { listId: 'b', text: 'new\nowner:: Bo' });
  assert.equal(addPlacement(mk([]), view({ groupBy: 'owner' }), bo, lane0, 'new'), null);
});
