import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_FILTER, filterWork, repoOptions } from './connectors/workFilter.ts';

const mk = (o) => ({ source: 'github', id: o.ref, kind: 'pr', repo: 'a/x', ref: '#1', title: 'T', url: '', state: 'open', author: 'josh', assignees: [], at: '', ...o });
const items = [
  mk({ ref: '#1', title: 'Fix Login', repo: 'a/x' }),
  mk({ ref: '#2', title: 'Docs', repo: 'b/y', kind: 'issue', state: 'closed', author: 'Ann', assignees: ['Bob'] }),
  mk({ ref: '#3', title: 'Merge me', repo: 'a/x', state: 'merged', assignees: ['Josh Hillard'] }),
];
const refs = (f) => filterWork(items, { ...NO_FILTER, ...f }).map((i) => i.ref);

test('no filter keeps all', () => assert.deepEqual(refs({}), ['#1', '#2', '#3']));
test('repo, state and kind', () => {
  assert.deepEqual(refs({ repo: 'a/x' }), ['#1', '#3']);
  assert.deepEqual(refs({ state: 'closed' }), ['#2']);
  assert.deepEqual(refs({ kind: 'issue' }), ['#2']);
});
test('text matches title, ref and repo case-insensitively', () => {
  assert.deepEqual(refs({ text: 'login' }), ['#1']);
  assert.deepEqual(refs({ text: '#3' }), ['#3']);
  assert.deepEqual(refs({ text: 'B/Y' }), ['#2']);
});
test('person matches author or assignee by substring', () => {
  assert.deepEqual(refs({ person: 'ann' }), ['#2']);
  assert.deepEqual(refs({ person: 'bob' }), ['#2']);
  assert.deepEqual(refs({ person: 'JOSH' }), ['#1', '#3']);
});
test('filters combine', () => {
  assert.deepEqual(refs({ repo: 'a/x', state: 'merged', person: 'hillard' }), ['#3']);
  assert.deepEqual(refs({ repo: 'b/y', kind: 'pr' }), []);
});
test('repoOptions is sorted and unique', () => assert.deepEqual(repoOptions(items), ['a/x', 'b/y']));
