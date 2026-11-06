import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultCfg, defaultView, isCollapsed, moveCollapsed, optColor, readCfg, renameListCfg, setCollapsed, writeCfg, SHOWN_KEYS } from './boardCfg.ts';

test('defaults', () => {
  const c = defaultCfg();
  assert.deepEqual(c.options.priority.map((o) => [o.name, o.color]), [['Urgent', 'red'], ['High', 'orange'], ['Normal', 'blue'], ['Low', 'gray']]);
  assert.deepEqual(c.options.health.map((o) => o.color), ['green', 'amber', 'red']);
  assert.equal(c.ownerCeiling, 3);
  assert.deepEqual(c.views, [defaultView('Board')]);
  assert.deepEqual(defaultView().shown, SHOWN_KEYS);
  assert.deepEqual(readCfg(null), c);
});

test('readCfg survives bad JSON and fills missing keys', () => {
  assert.deepEqual(readCfg('{nope'), defaultCfg());
  assert.deepEqual(readCfg('[1]'), defaultCfg());
  const c = readCfg('{"canopy":{"me":"Ada Park","views":[{"name":"Mine","groupBy":"owner"}]}}');
  assert.equal(c.me, 'Ada Park');
  assert.equal(c.views[0].groupBy, 'owner');
  assert.deepEqual(c.views[0].filters, defaultView().filters);
  assert.equal(c.options.priority.length, 4);
});

test('writeCfg keeps other keys and starts a fresh object from null or bad JSON', () => {
  const s = '{"kanban-plugin":"basic","list-collapse":[true,false],"lane-width":272}';
  const cfg = { ...defaultCfg(), me: 'Ada Park' };
  const out = JSON.parse(writeCfg(s, cfg));
  assert.deepEqual(out['list-collapse'], [true, false]);
  assert.equal(out['lane-width'], 272);
  assert.equal(out['kanban-plugin'], 'basic');
  assert.equal(readCfg(writeCfg(s, cfg)).me, 'Ada Park');
  assert.equal(JSON.parse(writeCfg(null, cfg))['kanban-plugin'], 'board');
  assert.equal(JSON.parse(writeCfg('garbage', cfg)).canopy.me, 'Ada Park');
});

test('collapse uses list-collapse and keeps other keys', () => {
  const s = '{"kanban-plugin":"basic","lane-width":272,"canopy":{"me":"x"}}';
  assert.equal(isCollapsed(s, 0), false);
  const out = setCollapsed(s, 3, 1, true);
  assert.deepEqual(JSON.parse(out)['list-collapse'], [false, true, false]);
  assert.equal(JSON.parse(out)['lane-width'], 272);
  assert.equal(JSON.parse(out).canopy.me, 'x');
  assert.equal(isCollapsed(out, 1), true);
  assert.deepEqual(JSON.parse(setCollapsed(out, 2, 1, false))['list-collapse'], [false, false]);
  assert.deepEqual(JSON.parse(setCollapsed(null, 2, 0, true))['list-collapse'], [true, false]);
  assert.equal(isCollapsed(null, 0), false);
});

test('optColor', () => {
  const c = defaultCfg();
  c.people = [{ name: 'Ada Park', color: 'teal' }];
  assert.equal(optColor(c, 'priority', 'High'), 'orange');
  assert.equal(optColor(c, 'owner', 'Ada Park'), 'teal');
  assert.equal(optColor(c, 'client', 'Nobody'), null);
  assert.equal(optColor(c, 'health', null), null);
});

test('collapse flags follow their lists when lists move or one is deleted', () => {
  const ids = (...xs) => xs.map((id) => ({ id }));
  const s = setCollapsed(null, 3, 0, true); // a collapsed, b and c open
  const moved = moveCollapsed(s, ids('a', 'b', 'c'), ids('b', 'c', 'a'));
  assert.deepEqual([0, 1, 2].map((i) => isCollapsed(moved, i)), [false, false, true]);
  const gone = moveCollapsed(s, ids('a', 'b', 'c'), ids('b', 'c'));
  assert.deepEqual([0, 1].map((i) => isCollapsed(gone, i)), [false, false]);
  assert.equal(moveCollapsed(null, ids('a'), ids('a')), null, 'no flags stored, nothing to move');
});

test('renaming a list carries its WIP limit, color and roles to the new title', () => {
  const c = { ...defaultCfg(), wip: { Doing: 3, Done: 9 }, listColors: { Doing: 'teal' }, nextUp: ['Doing'], active: ['Doing', 'Review'] };
  const r = renameListCfg(c, 'Doing', 'In progress');
  assert.deepEqual(r.wip, { Done: 9, 'In progress': 3 });
  assert.deepEqual(r.listColors, { 'In progress': 'teal' });
  assert.deepEqual(r.nextUp, ['In progress']);
  assert.deepEqual(r.active, ['In progress', 'Review']);
});
