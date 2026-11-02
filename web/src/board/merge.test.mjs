import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeBoards } from './merge.ts';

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
