import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adoptIds, anchorProse, keepIds, mergeBoards } from './merge.ts';

let n = 0;
const card = (text, checked = false) => ({ id: `c${n++}`, text, checked });
const list = (title, texts, complete = false) => ({ id: `l${n++}`, title, complete, cards: texts.map((t) => card(t)) });
const board = (lists, frontmatter = '---\n---') => ({ frontmatter, lists, archive: null, settings: null, eol: '\n', bom: false });
const reparse = (b) => board(b.lists.map((l) => list(l.title, l.cards.map((c) => c.text), l.complete)).map((l, i) => ({ ...l, cards: l.cards.map((c, k) => ({ ...c, checked: b.lists[i].cards[k].checked })) })), b.frontmatter);
const clone = (b) => structuredClone(b);
const shape = (b) => b.lists.map((l) => [l.title, l.complete, ...l.cards.map((c) => (c.checked ? `[x]${c.text}` : c.text))]);
const find = (b, text) => b.lists.flatMap((l) => l.cards).find((c) => c.text === text);

test('no local changes returns server unchanged', () => {
  const base = board([list('Todo', ['a', 'b'])]);
  const server = reparse(base);
  server.lists[0].cards.push(card('c'));
  server.frontmatter = 'new';
  assert.deepEqual(mergeBoards(base, clone(base), server), { board: server, dropped: 0 });
});

test('local add and server add in the same list both survive', () => {
  const base = board([list('Todo', ['a', 'b'])]);
  const local = clone(base); local.lists[0].cards.splice(1, 0, card('mine'));
  const server = reparse(base); server.lists[0].cards.push(card('theirs')); server.frontmatter = 'fm2';
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['Todo', false, 'a', 'mine', 'b', 'theirs']]);
  assert.equal(r.frontmatter, 'fm2');
  assert.equal(r.lists[0].id, local.lists[0].id);
  assert.equal(find(r, 'a').id, local.lists[0].cards[0].id);
  assert.equal(find(r, 'theirs').id, server.lists[0].cards[2].id);
  assert.equal(dropped, 0);
});

test('local move survives a server edit of another card', () => {
  const base = board([list('Todo', ['a', 'b']), list('Done', [])]);
  const local = clone(base); local.lists[1].cards.push(local.lists[0].cards.shift());
  const server = reparse(base); server.lists[0].cards[1].text = 'b2';
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['Todo', false, 'b2'], ['Done', false, 'a']]);
  assert.equal(dropped, 0);
});

test('local delete of a card the server edited keeps the server card', () => {
  const base = board([list('Todo', ['a', 'b'])]);
  const local = clone(base); local.lists[0].cards.shift();
  const server = reparse(base); server.lists[0].cards[0].text = 'a2';
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['Todo', false, 'a2', 'b']]);
  assert.equal(dropped, 1);
});

test('local edit of a card the server deleted is dropped', () => {
  const base = board([list('Todo', ['a', 'b'])]);
  const local = clone(base); local.lists[0].cards[0].text = 'a2';
  const server = reparse(base); server.lists[0].cards.shift();
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['Todo', false, 'b']]);
  assert.equal(dropped, 1);
});

test('local list rename keeps a server card added to that list', () => {
  const base = board([list('Todo', ['a'])]);
  const local = clone(base); local.lists[0].title = 'Next';
  const server = reparse(base); server.lists[0].cards.push(card('new'));
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['Next', false, 'a', 'new']]);
  assert.equal(dropped, 0);
});

test('local list reorder keeps a server-only list in place', () => {
  const base = board([list('A', []), list('B', []), list('C', [])]);
  const local = clone(base); local.lists.reverse();
  const server = reparse(base); server.lists.splice(1, 0, list('S', ['s']));
  const { board: r } = mergeBoards(base, local, server);
  assert.deepEqual(r.lists.map((l) => l.title), ['C', 'S', 'B', 'A']);
});

test('duplicate card texts are matched by occurrence', () => {
  const base = board([list('Todo', ['x', 'x', 'x'])]);
  const local = clone(base); local.lists[0].cards[1].text = 'y';
  const server = reparse(base);
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['Todo', false, 'x', 'y', 'x']]);
  assert.equal(dropped, 0);
});

test('checked toggle applies when the server left it alone', () => {
  const base = board([list('Todo', ['a', 'b'])]);
  const local = clone(base); local.lists[0].cards[0].checked = true; local.lists[0].cards[1].checked = true;
  const server = reparse(base); server.lists[0].cards[1].checked = true; server.lists[0].cards[1].text = 'b';
  server.lists[0].complete = true;
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['Todo', true, '[x]a', '[x]b']]);
  assert.equal(dropped, 1);
});

test('local add into a list the server deleted is dropped', () => {
  const base = board([list('Todo', ['a']), list('Gone', [])]);
  const local = clone(base); local.lists[1].cards.push(card('mine'));
  const server = reparse(base); server.lists.pop();
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['Todo', false, 'a']]);
  assert.equal(dropped, 1);
});

test('local list delete keeps a list holding unseen server cards', () => {
  const base = board([list('Todo', ['a']), list('Old', ['o'])]);
  const local = clone(base); local.lists.pop();
  const kept = reparse(base); kept.lists[1].cards.push(card('fresh'));
  assert.equal(mergeBoards(base, local, kept).dropped, 1);
  assert.deepEqual(shape(mergeBoards(base, local, reparse(base)).board), [['Todo', false, 'a']]);
});

test('a second conflict after a merge keeps both sides when the base adopts merged ids', () => {
  const base = board([list('Todo', ['a', 'b'])]);
  const local = clone(base); local.lists[0].cards.push(card('mine'));
  const server = reparse(base); server.lists[0].cards[1].text = 'b2';
  const first = mergeBoards(base, local, server).board;
  const base2 = adoptIds(server, first);
  const local2 = clone(first); local2.lists[0].cards[0].checked = true;
  const server2 = reparse(server); server2.lists[0].cards.push(card('theirs'));
  const { board: r, dropped } = mergeBoards(base2, local2, server2);
  assert.deepEqual(shape(r), [['Todo', false, '[x]a', 'b2', 'mine', 'theirs']]);
  assert.equal(dropped, 0);
});

test('local list delete keeps the list when Obsidian moved a card into it', () => {
  const base = board([list('A', ['a']), list('B', ['b'])]);
  const local = clone(base); local.lists.splice(0, 1);
  const server = reparse(base); server.lists[0].cards.push(server.lists[1].cards.pop());
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['A', false, 'b'], ['B', false]]);
  assert.equal(dropped, 1);
});

test('an Obsidian list reorder survives a local card edit', () => {
  const base = board([list('A', ['a']), list('B', ['b'])]);
  const local = clone(base); local.lists[0].cards[0].text = 'a2';
  const server = reparse(base); server.lists.reverse();
  const { board: r } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['B', false, 'b'], ['A', false, 'a2']]);
});

const withArchive = (b, archive) => ({ ...b, archive });

test('archive: local edit carried when server kept base', () => {
  const base = board([list('Todo', ['a', 'b'])]);
  const local = clone(base); local.lists[0].cards.splice(0, 1); local.archive = '***\n\n## Archive\n\n- [x] a';
  const server = reparse(base); server.lists[0].cards.push(card('c'));
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['Todo', false, 'b', 'c']]);
  assert.equal(r.archive, local.archive);
  assert.equal(dropped, 0);
});

test('archive: server edit kept when local archive unchanged', () => {
  const base = withArchive(board([list('Todo', ['a'])]), '***\n\n## Archive\n\n- [x] z');
  const local = clone(base); local.lists[0].cards[0].text = 'a2';
  const server = withArchive(reparse(base), '***\n\n## Archive');
  assert.equal(mergeBoards(base, local, server).board.archive, '***\n\n## Archive');
});

test('archive: both changed, local additions appended to server archive', () => {
  const base = withArchive(board([list('Todo', ['a', 'b'])]), '***\n\n## Archive\n\n- [x] z');
  const local = clone(base); local.lists[0].cards.splice(0, 1); local.archive += '\n- [x] a';
  const server = withArchive(reparse(base), base.archive + '\n- [x] y');
  const { board: r } = mergeBoards(base, local, server);
  assert.equal(r.archive, '***\n\n## Archive\n\n- [x] z\n- [x] y\n- [x] a');
  assert.deepEqual(shape(r), [['Todo', false, 'b']]);
  const nullServer = withArchive(reparse(base), null);
  assert.equal(mergeBoards(base, local, nullServer).board.archive, '***\n\n## Archive\n\n- [x] a');
});

test('duplicate list titles pair by position after Obsidian renames one', () => {
  const base = board([list('A', ['x']), list('A', ['y'])]);
  const local = clone(base); local.lists[1].cards.push(card('mine'));
  const server = reparse(base); server.lists[0].title = 'B';
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['B', false, 'x'], ['A', false, 'y', 'mine']]);
  assert.equal(r.lists[1].id, local.lists[1].id);
  assert.equal(dropped, 0);
});

test('duplicate list titles keep local edits in each list', () => {
  const base = board([list('A', ['x']), list('A', ['y'])]);
  const local = clone(base); local.lists[0].cards[0].text = 'x2'; local.lists[1].cards[0].text = 'y2';
  const server = reparse(base); server.lists[0].title = 'B'; server.lists.push(list('C', []));
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['B', false, 'x2'], ['A', false, 'y2'], ['C', false]]);
  assert.equal(dropped, 0);
});

test('archive: both sides archive the same card gives one line', () => {
  const base = withArchive(board([list('Todo', ['a', 'b'])]), '***\n\n## Archive');
  const local = clone(base); local.lists[0].cards.splice(0, 1); local.archive += '\n- [x] a\n- [x] b';
  const server = withArchive(reparse(base), base.archive + '\n- [x] a');
  server.lists[0].cards.splice(0, 1);
  local.lists[0].cards.splice(0, 1);
  assert.equal(mergeBoards(base, local, server).board.archive, '***\n\n## Archive\n- [x] a\n- [x] b');
});

test('archive: local restore of z while Obsidian archives y', () => {
  const base = withArchive(board([list('Todo', ['y'])]), '***\n\n## Archive\n\n- [x] z');
  const local = clone(base); local.lists[0].cards.push(card('z')); local.archive = '***\n\n## Archive';
  const server = withArchive(reparse(base), base.archive + '\n- [x] y'); server.lists[0].cards = [];
  const { board: r } = mergeBoards(base, local, server);
  assert.equal(r.archive, '***\n\n## Archive\n\n- [x] y');
  assert.deepEqual(shape(r), [['Todo', false, 'z']]);
});

test('archive: unrelated server additions survive a local restore', () => {
  const base = withArchive(board([list('Todo', [])]), '***\n\n## Archive\n\n- [x] z\n- [x] q');
  const local = clone(base); local.lists[0].cards.push(card('z')); local.archive = '***\n\n## Archive\n\n- [x] q';
  const server = withArchive(reparse(base), base.archive + '\n- [x] s');
  assert.equal(mergeBoards(base, local, server).board.archive, '***\n\n## Archive\n\n- [x] q\n- [x] s');
});

test('duplicate list titles: Obsidian renames the first A', () => {
  const base = board([list('A', ['x']), list('A', ['y'])]);
  const local = clone(base); local.lists[0].cards.push(card('m0')); local.lists[1].cards.push(card('m1'));
  const server = reparse(base); server.lists[0].title = 'B';
  const { board: r } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['B', false, 'x', 'm0'], ['A', false, 'y', 'm1']]);
});

test('duplicate list titles: Obsidian inserts C first', () => {
  const base = board([list('A', ['x']), list('A', ['y'])]);
  const local = clone(base); local.lists[0].cards.push(card('m0')); local.lists[1].cards.push(card('m1'));
  const server = reparse(base); server.lists.unshift(list('C', ['c']));
  const { board: r } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['C', false, 'c'], ['A', false, 'x', 'm0'], ['A', false, 'y', 'm1']]);
});

test('duplicate empty list titles pair in order of appearance', () => {
  const base = board([list('A', []), list('A', [])]);
  const local = clone(base); local.lists[0].cards.push(card('m0')); local.lists[1].cards.push(card('m1'));
  const server = reparse(base); server.lists.unshift(list('C', []));
  const { board: r } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['C', false], ['A', false, 'm0'], ['A', false, 'm1']]);
});

test('prose stays above the same card when cards are added, moved or deleted above it', () => {
  const prev = board([{ ...list('A', ['one', 'two', 'three']), extra: ['note', 'tail'], extraAt: [1, null] }, list('B', ['x'])]);
  assert.equal(anchorProse(prev, prev), prev, 'nothing moved keeps the same board');
  const next = clone(prev);
  next.lists[0].cards.unshift(next.lists[1].cards.pop());
  assert.deepEqual(anchorProse(prev, next).lists[0].extraAt, [2, null]);
  const moved = clone(prev);
  moved.lists[0].cards.splice(0, 1);
  assert.deepEqual(anchorProse(prev, moved).lists[0].extraAt, [0, null]);
  const gone = clone(prev);
  gone.lists[0].cards.splice(1, 1);
  assert.deepEqual(anchorProse(prev, gone).lists[0].extraAt, [1, null], 'the next card below takes the anchor');
  const last = clone(prev);
  last.lists[0].cards.splice(1, 2);
  assert.deepEqual(anchorProse(prev, last).lists[0].extraAt, [null, null], 'no card left below means the end');
});

test('a keyboard move anchors every preview from the grab origin, so a card that leaves and comes back keeps its prose', () => {
  const origin = board([{ ...list('A', ['a', 'b', 'c']), extra: ['note'], extraAt: [1] }, list('B', [])]);
  const away = clone(origin);
  away.lists[1].cards.push(away.lists[0].cards.splice(1, 1)[0]);
  const p1 = anchorProse(origin, away);
  assert.deepEqual(p1.lists[0].extraAt, [1], 'prose waits above c while b is away');
  const back = clone(p1);
  back.lists[0].cards.splice(1, 0, back.lists[1].cards.pop());
  assert.deepEqual(anchorProse(origin, back).lists[0].extraAt, [1]);
  assert.equal(anchorProse(origin, { ...back, lists: [{ ...back.lists[0], extra: ['other'] }, back.lists[1]] }).lists[0].extra[0], 'other', 'changed prose is left alone');
});

test('a merge keeps Obsidian prose above the same card when a local card goes above it', () => {
  const base = board([list('A', ['one', 'two'])]);
  const local = clone(base); local.lists[0].cards.unshift(card('mine'));
  const server = reparse(base);
  server.lists[0] = { ...server.lists[0], extra: ['note'], extraAt: [1] };
  const { board: r } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['A', false, 'mine', 'one', 'two']]);
  assert.deepEqual(r.lists[0].extraAt, [2]);
  const cut = clone(base); cut.lists[0].cards.pop();
  assert.deepEqual(mergeBoards(base, cut, server).board.lists[0].extraAt, [null]);
});

test('a local list delete keeps the list when Obsidian added prose to it', () => {
  const base = board([list('Keep', ['a']), { ...list('Gone', ['b']), extra: [], extraAt: [] }]);
  const server = reparse(base);
  server.lists[1] = { ...server.lists[1], extra: ['Important note'], extraAt: [0] };
  const local = { ...clone(base), lists: [clone(base).lists[0]] };
  const { board: merged, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(merged.lists.map((l) => l.title), ['Keep', 'Gone']);
  assert.deepEqual(merged.lists[1].extra, ['Important note']);
  assert.equal(dropped, 1);
});

const ids = (b) => b.lists.map((l) => [l.id, ...l.cards.map((c) => c.id)]);
const allIds = (b) => b.lists.flatMap((l) => [l.id, ...l.cards.map((c) => c.id)]);

test('keepIds: a card Obsidian inserted above keeps its own id; the others keep theirs by text', () => {
  const local = board([list('Todo', ['a', 'b']), list('Done', ['c'])]);
  const server = reparse(local);
  server.lists[0].cards.unshift(card('new'));
  const out = keepIds(local, server);
  assert.equal(find(out, 'a').id, find(local, 'a').id);
  assert.equal(find(out, 'b').id, find(local, 'b').id);
  assert.equal(find(out, 'new').id, find(server, 'new').id);
  assert.equal(out.lists[1].id, local.lists[1].id);
  assert.equal(new Set(allIds(out)).size, allIds(out).length);
});

test('keepIds: a card Obsidian edited or replaced gets an id no local card holds, so its node never shows other text', () => {
  const local = board([list('Todo', ['a', 'b', 'c'])]);
  const server = reparse(local);
  server.lists[0].cards[1].text = 'b edited';
  server.lists[0].cards.splice(2, 1);
  const out = keepIds(local, server);
  const localIds = new Set(allIds(local));
  assert.equal(out.lists[0].id, local.lists[0].id);
  assert.equal(out.lists[0].cards[0].id, local.lists[0].cards[0].id);
  assert.ok(!localIds.has(find(out, 'b edited').id));
});

test('keepIds: a card moved to another list keeps its id; a renamed list keeps its id by the cards it still holds', () => {
  const local = board([list('Todo', ['a', 'b']), list('Done', ['c'])]);
  const server = reparse(local);
  server.lists[0].title = 'Next';
  server.lists[1].cards.push(server.lists[0].cards.shift());
  server.lists.unshift(list('Ideas', ['z']));
  const out = keepIds(local, server);
  assert.equal(out.lists[1].id, local.lists[0].id);
  assert.equal(out.lists[2].id, local.lists[1].id);
  assert.ok(!allIds(local).includes(out.lists[0].id));
  assert.equal(out.lists[2].cards[1].id, find(local, 'a').id);
  assert.equal(new Set(allIds(out)).size, allIds(out).length);
});

test('keepIds: the same text in two lists pairs within its own list first', () => {
  const local = board([list('Todo', ['Task']), list('Later', ['Task'])]);
  const server = reparse(local);
  server.lists[0].cards[0].text = 'Task v2';
  const out = keepIds(local, server);
  assert.equal(out.lists[1].cards[0].id, local.lists[1].cards[0].id);
  assert.ok(!allIds(local).includes(out.lists[0].cards[0].id));
});

test('keepIds: duplicate texts pair by occurrence; ids already local stay and are never handed out twice', () => {
  const local = board([list('Todo', ['x', 'x', 'y'])]);
  const merged = reparse(local);
  merged.lists[0].id = local.lists[0].id;
  merged.lists[0].cards[2].id = local.lists[0].cards[2].id; // a merge kept this id for 'y' already
  const out = keepIds(local, merged);
  assert.deepEqual(ids(out), ids(local));
});

test('keepIds: server ids that restarted and repeat local ids with other text are replaced, never shared', () => {
  const local = board([list('Todo', ['One', 'Two'])]);
  const server = board([{ id: local.lists[0].id, title: 'Todo', complete: false, cards: [
    { id: local.lists[0].cards[0].id, text: 'Zero', checked: false },
    { id: local.lists[0].cards[1].id, text: 'One', checked: false },
    { id: 'fresh', text: 'Two', checked: false },
  ] }]);
  const out = keepIds(local, server);
  assert.equal(find(out, 'One').id, find(local, 'One').id);
  assert.equal(find(out, 'Two').id, find(local, 'Two').id);
  assert.ok(!allIds(local).includes(find(out, 'Zero').id));
  assert.equal(new Set(allIds(out)).size, allIds(out).length);
});

test('keepIds: a 409 merge result keeps local ids and gives the card Obsidian edited a new one', () => {
  const base = board([list('Todo', ['a', 'b'])]);
  const local = clone(base);
  local.lists[0].cards.push(card('mine'));
  const server = reparse(base);
  server.lists[0].cards[0].text = 'a from obsidian';
  const { board: merged } = mergeBoards(base, local, server);
  const out = keepIds(local, merged);
  assert.equal(find(out, 'b').id, find(local, 'b').id);
  assert.equal(find(out, 'mine').id, find(local, 'mine').id);
  assert.ok(!allIds(local).includes(find(out, 'a from obsidian').id));
  assert.equal(new Set(allIds(out)).size, allIds(out).length);
});

test('keepIds: two lists with the same title keep their own ids by shared cards when Obsidian swaps them', () => {
  const local = board([list('Notes', ['alpha', 'beta']), list('Notes', ['gamma'])]);
  const server = reparse(board([local.lists[1], local.lists[0]]));
  const out = keepIds(local, server);
  assert.equal(out.lists[0].id, local.lists[1].id);
  assert.equal(out.lists[1].id, local.lists[0].id);
  assert.equal(find(out, 'gamma').id, find(local, 'gamma').id);
});

test('keepIds: a renamed list that ties two local lists on shared cards keeps the id of the list at its own place', () => {
  const local = board([list('P', ['a']), list('Q', ['b'])]);
  const server = board([list('New', ['z']), list('Merged', ['a', 'b'])]);
  const out = keepIds(local, server);
  assert.equal(out.lists[1].id, local.lists[1].id);
  assert.notEqual(out.lists[0].id, local.lists[0].id);
});

test('archive: a merge keeps the checkbox of each card local archived, as Obsidian Kanban does', () => {
  const base = withArchive(board([list('Todo', ['a', 'b'])]), '***\n\n## Archive\n\n- [x] z');
  const local = clone(base); local.lists[0].cards = []; local.archive += '\n- [ ] a\n- [x] b';
  const server = withArchive(reparse(base), base.archive + '\n- [x] y');
  assert.equal(mergeBoards(base, local, server).board.archive, '***\n\n## Archive\n\n- [x] z\n- [x] y\n- [ ] a\n- [x] b');
});

test('archive: a local archived copy of a text already archived keeps its own checkbox', () => {
  const base = withArchive(board([list('Todo', ['Repeat'])]), '***\n\n## Archive\n\n- [x] Repeat');
  const local = clone(base); local.lists[0].cards = []; local.archive += '\n- [ ] Repeat';
  const server = withArchive(reparse(base), base.archive + '\n- [x] Other');
  assert.equal(mergeBoards(base, local, server).board.archive, '***\n\n## Archive\n\n- [x] Repeat\n- [x] Other\n- [ ] Repeat');
});

test('settings merge three-way: local wins if server unchanged, else server wins and counts a drop', () => {
  const base = { ...board([list('Todo', ['a'])]), settings: '{"a":1}' };
  const localOnly = { ...clone(base), settings: '{"a":2}' };
  const r1 = mergeBoards(base, localOnly, { ...reparse(base), settings: '{"a":1}' });
  assert.equal(r1.board.settings, '{"a":2}');
  assert.equal(r1.dropped, 0);
  const r2 = mergeBoards(base, localOnly, { ...reparse(base), settings: '{"a":3}' });
  assert.equal(r2.board.settings, '{"a":3}');
  assert.equal(r2.dropped, 1);
  const cardEdit = clone(base); cardEdit.lists[0].cards[0].text = 'a2';
  const r3 = mergeBoards(base, cardEdit, { ...reparse(base), settings: '{"a":4}' });
  assert.equal(r3.board.settings, '{"a":4}');
  assert.equal(r3.dropped, 0);
});

test('server moves a card while another card is selected and local is unchanged', () => {
  const base = board([list('Todo', ['A', 'B']), list('Done', [])]);
  const local = clone(base);
  const server = reparse(base); server.lists[1].cards.push(server.lists[0].cards.pop());
  const { board: r, dropped } = mergeBoards(base, local, server);
  const merged = keepIds(local, r);
  assert.deepEqual(shape(merged), [['Todo', false, 'A'], ['Done', false, 'B']]);
  assert.equal(find(merged, 'A').id, local.lists[0].cards[0].id);
  assert.equal(dropped, 0);
});

test('a same-text card Obsidian added to an earlier list does not take the local edit', () => {
  const base = board([list('A', []), list('B', ['t'])]);
  const local = clone(base); local.lists[1].cards[0].text = 't2';
  const server = reparse(base); server.lists[0].cards.push(card('t'));
  const { board: r, dropped } = mergeBoards(base, local, server);
  assert.deepEqual(shape(r), [['A', false, 't'], ['B', false, 't2']]);
  assert.equal(dropped, 0);
});
