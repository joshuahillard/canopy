import { test } from 'node:test';
import assert from 'node:assert/strict';
import { archiveCards, archivedCards, removeArchived, restoreArchived } from './archive.ts';

const board = (archive) => ({ frontmatter: '', lists: [
  { id: 'l1', title: 'Todo', complete: false, cards: [{ id: 'a', text: 'Alpha #x', checked: false }, { id: 'b', text: 'Beta\nmore\n\nend', checked: true }] },
  { id: 'l2', title: 'Done', complete: true, cards: [] },
], archive, settings: null, eol: '\n', bom: false });

test('archive created from null, round trip through restore', () => {
  const b0 = board(null);
  const b1 = archiveCards(b0, ['b', 'a']);
  assert.equal(b0.lists[0].cards.length, 2);
  assert.deepEqual(b1.lists[0].cards, []);
  assert.equal(b1.archive, '***\n\n## Archive\n\n- [x] Alpha #x\n- [x] Beta\n    more\n\n    end');
  assert.deepEqual(archivedCards(b1), [{ index: 0, text: 'Alpha #x', checked: true }, { index: 1, text: 'Beta\nmore\n\nend', checked: true }]);
  const b2 = restoreArchived(b1, 1, 'l2');
  assert.equal(b2.archive, '***\n\n## Archive\n\n- [x] Alpha #x');
  assert.deepEqual(b2.lists[1].cards.map((c) => [c.text, c.checked]), [['Beta\nmore\n\nend', false]]);
  assert.ok(b2.lists[1].cards[0].id);
  const b3 = restoreArchived(b2, 0, 'l1');
  assert.equal(b3.archive, '***\n\n## Archive');
  assert.deepEqual(archivedCards(b3), []);
});

test('existing archive lines stay byte-identical', () => {
  const old = '***\n\n## Archive\n\n- [X] Old  one  \n\t\ttabbed\n- [x] Two';
  const b = archiveCards(board(old), ['a']);
  assert.ok(b.archive.startsWith(old + '\n'));
  assert.equal(b.archive.slice(old.length), '\n- [x] Alpha #x');
  assert.deepEqual(archivedCards(b).map((c) => c.text), ['Old  one  \n\ttabbed', 'Two', 'Alpha #x']);
  assert.equal(restoreArchived(b, 2, 'l1').archive, old);
});

test('removeArchived drops one item per text and keeps other lines', () => {
  const a = '***\n\n## Archive\n\n- [x] y\n- [x] z\n    more\n- [x] y';
  assert.equal(removeArchived(a, ['z\nmore', 'y']), '***\n\n## Archive\n\n- [x] y');
  assert.equal(removeArchived(a, ['nope']), a);
});
