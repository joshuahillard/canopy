import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_INBOX_FILTERS as D, LINEAR_NO_PROJECT, applyInboxFilters, groupInboxItems, hasActiveInboxFilters, inboxFetchState, inboxItemRef, inboxItemStatus, linearProjectOptions, loadInboxFilters, saveInboxFilters } from './connectors/inboxFilters.ts';

const NOW = Date.parse('2026-11-04T12:00:00Z');
const gh = (o) => ({ provider: 'github', kind: 'pr', id: `u${o.number}`, number: 1, title: 'T', url: '', state: 'open', updatedAt: '2026-11-04T10:00:00Z', labels: [], assignees: [], draft: false, repo: 'a/x', ...o });
const ln = (o) => ({ provider: 'linear', kind: 'linear', id: `l${o.number}`, number: 1, title: 'L', url: '', state: 'Todo', stateType: 'unstarted', updatedAt: '2026-11-04T10:00:00Z', labels: [], assignees: [], draft: false, repo: 'Eng', teamName: 'Eng', ...o });
const f = (o) => ({ ...D, ...o, status: { ...D.status, ...o.status } });
const nums = (items) => items.map((i) => i.number).sort();

test('status labels', () => {
  assert.equal(inboxItemStatus(gh({ draft: true })), 'Draft');
  assert.equal(inboxItemStatus(gh({ state: 'merged' })), 'Merged');
  assert.equal(inboxItemStatus(gh({ state: 'closed' })), 'Closed');
  assert.equal(inboxItemStatus(ln({ stateType: 'canceled' })), 'Closed');
  assert.equal(inboxItemStatus(ln({ stateType: 'started' })), 'Open');
});

test('ref uses the Linear identifier', () => {
  assert.equal(inboxItemRef(ln({ number: 7, identifier: 'ENG-7' })), 'ENG-7');
  assert.equal(inboxItemRef(ln({ number: 7 })), '#7');
  assert.equal(inboxItemRef(gh({ number: 9 })), '#9');
});

test('sorted newest first, ties by repo then number', () => {
  const out = applyInboxFilters([gh({ number: 1, updatedAt: '2026-11-01T00:00:00Z' }), gh({ number: 2 }), gh({ number: 3 })], D, NOW);
  assert.deepEqual(out.map((i) => i.number), [3, 2, 1]);
});

test('status boxes narrow, none checked means all', () => {
  const items = [gh({ number: 1 }), gh({ number: 2, draft: true }), gh({ number: 3, state: 'merged' }), gh({ number: 4, state: 'closed' })];
  assert.equal(applyInboxFilters(items, D, NOW).length, 4);
  assert.deepEqual(nums(applyInboxFilters(items, f({ status: { draft: true, merged: true } }), NOW)), [2, 3]);
});

test('hidden repos, kinds and time window', () => {
  const items = [gh({ number: 1, repo: 'b/y' }), gh({ number: 2, kind: 'issue' }), gh({ number: 3, updatedAt: '2026-10-01T00:00:00Z' })];
  assert.deepEqual(nums(applyInboxFilters(items, f({ hiddenProjects: ['b/y'] }), NOW)), [2, 3]);
  assert.deepEqual(nums(applyInboxFilters(items, f({ hiddenKinds: ['issue'] }), NOW)), [1, 3]);
  assert.deepEqual(nums(applyInboxFilters(items, f({ time: 'week' }), NOW)), [1, 2]);
  assert.equal(applyInboxFilters(items, f({ time: 'month' }), NOW).length, 2);
});

test('hidden Linear projects include the no-project bucket and do not touch GitHub', () => {
  const items = [ln({ number: 1, projectId: 'p1' }), ln({ number: 2 }), ln({ number: 3, projectId: 'p2' }), gh({ number: 4 })];
  assert.deepEqual(nums(applyInboxFilters(items, f({ hiddenLinearProjects: ['p1', LINEAR_NO_PROJECT] }), NOW)), [3, 4]);
});

test('search matches title, identifier, labels, assignee and number', () => {
  const items = [gh({ number: 12, title: 'Fix login', labels: [{ name: 'bug', color: '' }] }), ln({ number: 5, identifier: 'ENG-5', assignees: [{ login: 'josh' }] })];
  const n = (search) => applyInboxFilters(items, f({ search }), NOW).length;
  assert.equal(n('login'), 1);
  assert.equal(n('BUG'), 1);
  assert.equal(n('eng-5'), 1);
  assert.equal(n('josh'), 1);
  assert.equal(n('#12'), 1);
  assert.equal(n('zzz'), 0);
});

test('fetch state widens for closed and merged', () => {
  assert.equal(inboxFetchState(D), 'all');
  assert.equal(inboxFetchState(f({ status: { open: true } })), 'open');
  assert.equal(inboxFetchState(f({ status: { open: true, merged: true } })), 'all');
});

test('hasActiveInboxFilters', () => {
  assert.equal(hasActiveInboxFilters(D, 'github'), false);
  assert.equal(hasActiveInboxFilters(f({ assignedToMe: true }), 'github'), true);
  assert.equal(hasActiveInboxFilters(f({ hiddenKinds: ['pr'] }), 'linear'), false);
  assert.equal(hasActiveInboxFilters(f({ status: { merged: true } }), 'linear'), false);
  assert.equal(hasActiveInboxFilters(D, 'linear', ['t1']), true);
  assert.equal(hasActiveInboxFilters(f({ hiddenLinearProjects: ['p'] }), 'linear'), true);
});

test('linear project options sort by name with No project last', () => {
  const out = linearProjectOptions([ln({ number: 1, projectId: 'b', projectName: 'Zed' }), ln({ number: 2, projectId: 'a', projectName: 'Alpha' }), ln({ number: 3 }), gh({ number: 4 })]);
  assert.deepEqual(out, [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Zed' }, { id: LINEAR_NO_PROJECT, name: 'No project' }]);
});

test('grouping: GitHub by repo, Linear by team then project', () => {
  const g = groupInboxItems([gh({ number: 1 }), gh({ number: 2, repo: 'b/y' }), gh({ number: 3 })]);
  assert.deepEqual(g.map((x) => [x.label, x.items.length]), [['a/x', 2], ['b/y', 1]]);
  const l = groupInboxItems([ln({ number: 1, projectId: 'p', projectName: 'Alpha' }), ln({ number: 2 }), ln({ number: 3, projectId: 'p', projectName: 'Alpha' })]);
  assert.deepEqual(l.map((x) => [x.label, x.items.length]), [['Eng / Alpha', 2], ['Eng', 1]]);
});

test('filters persist per provider and tolerate junk', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  saveInboxFilters('github', f({ assignedToMe: true, time: 'week', hiddenProjects: ['a/x'] }));
  assert.equal(loadInboxFilters('github').assignedToMe, true);
  assert.equal(loadInboxFilters('github').time, 'week');
  assert.deepEqual(loadInboxFilters('linear'), D);
  store.set('canopy.inboxFilters.linear', '{"time":"yesterday","hiddenKinds":["x","pr"],"hiddenProjects":"no"}');
  const l = loadInboxFilters('linear');
  assert.equal(l.time, 'all');
  assert.deepEqual(l.hiddenKinds, ['pr']);
  assert.deepEqual(l.hiddenProjects, []);
  store.set('canopy.inboxFilters.linear', 'not json');
  assert.deepEqual(loadInboxFilters('linear'), D);
});
