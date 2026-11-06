import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inboxItemStatus } from './inboxFilters.ts';

test('a closed or merged draft pull request reads as Closed or Merged, an open one as Draft', () => {
  assert.equal(inboxItemStatus({ kind: 'pr', state: 'closed', draft: true }), 'Closed');
  assert.equal(inboxItemStatus({ kind: 'pr', state: 'merged', draft: true }), 'Merged');
  assert.equal(inboxItemStatus({ kind: 'pr', state: 'open', draft: true }), 'Draft');
  assert.equal(inboxItemStatus({ kind: 'pr', state: 'open', draft: false }), 'Open');
});
