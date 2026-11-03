import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_KEYS, getField, parseFields, readyGaps, setField, stampBoard, stampUpdated, stripFields } from './fields.ts';

const TEXT = 'Ship the Juniper Labs report #ops @{2026-11-10}\nowner:: Ada Park\nsize:: 3\nblocked:: yes\nx:: keep me\nfree prose line';

test('parseFields reads known lines, due from the token, blocked yes/no', () => {
  const f = parseFields(TEXT);
  assert.equal(f.owner, 'Ada Park');
  assert.equal(f.size, 3);
  assert.equal(f.due, '2026-11-10');
  assert.equal(f.blocked, true);
  assert.equal(f.client, null);
  assert.equal(parseFields('t\nblocked:: no').blocked, false);
  assert.equal(parseFields('t\nsize:: lots').size, null);
});

test('field lines on the title line or unknown keys are ignored', () => {
  assert.equal(getField('owner:: Ada', 'owner'), null);
  assert.equal(getField(TEXT, 'client'), null);
  assert.equal(FIELD_KEYS.includes('x'), false);
});

test('setField replaces in place, appends after the last field line, removes on null or empty', () => {
  assert.equal(setField(TEXT, 'owner', 'Sam Lee').split('\n')[1], 'owner:: Sam Lee');
  const added = setField(TEXT, 'client', 'Juniper Labs').split('\n');
  assert.deepEqual(added.slice(1, 6), ['owner:: Ada Park', 'size:: 3', 'blocked:: yes', 'client:: Juniper Labs', 'x:: keep me']);
  assert.equal(setField('Title\nbody', 'owner', 'Ada'), 'Title\nowner:: Ada\nbody');
  assert.equal(setField('Title', 'owner', 'Ada'), 'Title\nowner:: Ada');
  assert.equal(setField(TEXT, 'size', null).includes('size::'), false);
  assert.equal(setField(TEXT, 'size', '').includes('size::'), false);
  assert.equal(setField('Title', 'owner', null), 'Title');
  assert.equal(setField('Title', 'owner', 'A\nB'), 'Title\nowner:: A B');
});

test('unknown keys and other lines round-trip through edits', () => {
  const out = setField(setField(TEXT, 'owner', null), 'owner', 'Ada Park');
  assert.ok(out.includes('x:: keep me') && out.includes('free prose line') && out.includes('@{2026-11-10}'));
  assert.equal(stripFields(TEXT), 'Ship the Juniper Labs report #ops @{2026-11-10}\nx:: keep me\nfree prose line');
});

test('stampUpdated sets and replaces updated', () => {
  const a = stampUpdated('T', '2026-11-03');
  assert.equal(a, 'T\nupdated:: 2026-11-03');
  assert.equal(stampUpdated(a, '2026-11-04'), 'T\nupdated:: 2026-11-04');
});

test('stampBoard stamps only changed, moved or new cards', () => {
  const mk = (lists) => ({ frontmatter: '', lists, archive: null, settings: null, eol: '\n', bom: false });
  const prev = mk([
    { id: 'l1', title: 'A', complete: false, cards: [{ id: 'c1', text: 'one', checked: false }, { id: 'c2', text: 'two', checked: false }] },
    { id: 'l2', title: 'B', complete: false, cards: [{ id: 'c3', text: 'three', checked: false }] },
  ]);
  assert.equal(stampBoard(null, prev, '2026-11-03'), prev);
  assert.equal(stampBoard(prev, prev, '2026-11-03'), prev);
  const next = structuredClone(prev);
  next.lists[0].cards[0].text = 'one edited';
  const [moved] = next.lists[0].cards.splice(1, 1);
  next.lists[1].cards.push(moved);
  next.lists[1].cards.push({ id: 'c4', text: 'new', checked: false });
  next.lists[1].cards.push({ id: 'c5', text: '', checked: false });
  const out = stampBoard(prev, next, '2026-11-03');
  assert.equal(out.lists[0].cards[0].text, 'one edited\nupdated:: 2026-11-03');
  assert.equal(out.lists[1].cards[0], next.lists[1].cards[0]);
  assert.equal(out.lists[1].cards[1].text, 'two\nupdated:: 2026-11-03');
  assert.equal(out.lists[1].cards[2].text, 'new\nupdated:: 2026-11-03');
  assert.equal(out.lists[1].cards[3].text, '');
});

test('readyGaps lists missing start, due, size, acceptance', () => {
  assert.deepEqual(readyGaps('T'), ['Start date', 'Due date', 'Size', 'Acceptance criteria']);
  assert.deepEqual(readyGaps(TEXT), ['Start date', 'Acceptance criteria']);
  assert.deepEqual(readyGaps('T @{2026-11-10}\nstart:: 2026-11-01\nsize:: 2\nacceptance:: report sent'), []);
});
