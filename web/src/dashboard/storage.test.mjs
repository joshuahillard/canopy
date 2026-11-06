import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

// storage.ts uses extensionless imports, so bundle it the way the app build does.
const bundle = await build({
  stdin: { contents: "export { PRESETS, normalize, normalizeSets, loadSets, loadSaved, loadLayout, saveIntoActive, STORAGE_KEY, SETS_KEY, LAYOUTS_KEY } from './storage.ts'; export { WIDGET_IDS } from './types.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'neutral',
});
const { PRESETS, normalize, normalizeSets, loadSets, loadSaved, loadLayout, saveIntoActive, STORAGE_KEY, SETS_KEY, LAYOUTS_KEY, WIDGET_IDS } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('every preset lists each widget once', () => {
  for (const [name, make] of Object.entries(PRESETS)) {
    const ids = make().map(i => i.id);
    assert.equal(new Set(ids).size, WIDGET_IDS.length, name);
  }
});

test('normalize keeps saved order, drops unknown ids and bad ranges, appends new widgets', () => {
  const items = normalize({ items: [
    { id: 'models', size: 3, range: 'year' },
    { id: 'bogus', size: 1 },
    { id: 'costByDay', range: 'decade' },
    { id: 'models', size: 1 },
  ] });
  assert.equal(items[0].id, 'models');
  assert.equal(items[0].size, 3);
  assert.equal(items[0].range, 'year');
  assert.equal(items[1].id, 'costByDay');
  assert.equal(items[1].range, 'days30', 'decade is not offered for cost per day');
  assert.equal(items.length, WIDGET_IDS.length);
});

test('normalize falls back to the default layout on junk', () => {
  assert.equal(normalize('nope').length, WIDGET_IDS.length);
  assert.equal(normalize(null)[0].id, 'repoGraphs');
});

test('B157: normalize keeps a widget cost choice only when it is a boolean', () => {
  const items = normalize({ items: [{ id: 'models', showCost: false }, { id: 'folders', showCost: true }, { id: 'tools', showCost: 'yes' }] });
  assert.deepEqual(items.slice(0, 3).map((i) => i.showCost), [false, true, undefined]);
});

test('normalize keeps tall only when true', () => {
  const items = normalize({ items: [{ id: 'folders', tall: true }, { id: 'tools', tall: 'yes' }] });
  assert.equal(items[0].tall, true);
  assert.equal(items[1].tall, undefined);
});

test('a saved layout named like a preset is kept under a new name and stays active', () => {
  const store = new Map([['canopy.dashboard.layouts.v1', JSON.stringify({ active: 'Everything', saved: { Everything: [{ id: 'models', size: 3 }] } })]]);
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const got = loadSaved();
  assert.equal(got.active, 'Everything (mine)');
  assert.equal(got.saved['Everything (mine)'][0].size, 3);
  delete globalThis.localStorage;
});

test('a stored copy of the old eight-tile Overview loads as the one-screen Overview; a custom layout stays', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const old = ['costToday', 'tokensToday', 'liveStrip', 'usageGraph', 'costByDay', 'models', 'recent', 'today'];
  const items = [...old.map(id => ({ id })), ...WIDGET_IDS.filter(id => !old.includes(id)).map(id => ({ id, hidden: true }))];
  store.set(STORAGE_KEY, JSON.stringify({ version: 1, items }));
  assert.deepEqual(loadLayout().filter(d => !d.hidden).map(d => d.id), PRESETS.Overview().filter(d => !d.hidden).map(d => d.id));
  const custom = [items[1], items[0], ...items.slice(2)];
  store.set(STORAGE_KEY, JSON.stringify({ version: 1, items: custom }));
  assert.equal(loadLayout().filter(d => !d.hidden).length, 8);
  delete globalThis.localStorage;
});

const COST = ['costToday', 'costByDay', 'costByProject', 'topChats', 'cache', 'month'];
const shown = (name) => PRESETS[name]().filter(d => !d.hidden).map(d => d.id);
const fakeStorage = (store = new Map()) => {
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  return store;
};

const USAGE = ['usageGraph', 'tokensToday', 'models', 'tools', 'folders', 'agentOutcomes', 'cloudAgents', 'liveStrip', 'activity'];

test('Overview has no cost widgets, puts productivity above usage and leads each group with its square graphs', () => {
  const ids = shown('Overview');
  assert.deepEqual(ids.slice(0, 2), ['repoGraphs', 'hours']);
  assert.deepEqual(ids.slice(-USAGE.length), USAGE);
  assert.deepEqual(ids.filter(id => COST.includes(id)), []);
  assert.equal(ids.length, WIDGET_IDS.length - COST.length);
});

test('Cost shows exactly the cost widgets; Usage has none; Everything is gone', () => {
  assert.deepEqual([...shown('Cost')].sort(), [...COST, 'models'].sort());
  assert.deepEqual(shown('Usage').filter(id => COST.includes(id)), []);
  assert.equal(PRESETS.Everything, undefined);
});

test('active Everything loads as Overview; a saved Everything keeps its items', () => {
  fakeStorage(new Map([['canopy.dashboard.layouts.v1', JSON.stringify({ active: 'Everything', saved: {} })]]));
  assert.equal(loadSaved().active, 'Overview');
  fakeStorage(new Map([['canopy.dashboard.layouts.v1', JSON.stringify({ active: 'Everything', saved: { Everything: [{ id: 'tools', size: 1 }] } })]]));
  const got = loadSaved();
  assert.equal(got.active, 'Everything (mine)');
  assert.equal(got.saved['Everything (mine)'][0].id, 'tools');
  delete globalThis.localStorage;
});

test('a working copy in the old Everything order resets to Overview', () => {
  const order = 'productivity,timeByProject,costToday,tokensToday,liveStrip,usageGraph,costByDay,models,month,cache,topChats,tools,recent,today,agentOutcomes,folders,hours,agentTime,repoGraphs'.split(',');
  const items = [...order.map(id => ({ id })), ...WIDGET_IDS.filter(id => !order.includes(id)).map(id => ({ id, hidden: true }))];
  fakeStorage(new Map([[STORAGE_KEY, JSON.stringify({ version: 1, items })]]));
  assert.deepEqual(loadLayout().filter(d => !d.hidden).map(d => d.id), shown('Overview'));
  delete globalThis.localStorage;
});

test('a working copy in an old preset order moves to the new order; a hand-made order and new widgets stay', () => {
  const visible = (order) => [...order.map(id => ({ id })), ...WIDGET_IDS.filter(id => !order.includes(id) && id !== 'cloudAgents').map(id => ({ id, hidden: true }))];
  const oldOverview = 'usageGraph,tokensToday,models,timeByProject,liveStrip,productivity,agentTime,hours,tools,folders,agentOutcomes,recent,today,agentsWorking,waitingOnYou,activity,stats,repoGraphs'.split(',');
  fakeStorage(new Map([[STORAGE_KEY, JSON.stringify({ version: 1, items: visible(oldOverview) })]]));
  assert.deepEqual(loadLayout().filter(d => !d.hidden).map(d => d.id), shown('Overview'));
  const oldUsage = 'productivity,timeByProject,tokensToday,agentTime,usageGraph,models,folders,tools,hours'.split(',');
  fakeStorage(new Map([[STORAGE_KEY, JSON.stringify({ version: 1, items: visible(oldUsage) })]]));
  assert.deepEqual(loadLayout().filter(d => !d.hidden).map(d => d.id), shown('Usage'));
  const mine = [oldOverview[1], oldOverview[0], ...oldOverview.slice(2)];
  fakeStorage(new Map([[STORAGE_KEY, JSON.stringify({ version: 1, items: visible(mine) })]]));
  assert.deepEqual(loadLayout().filter(d => !d.hidden).map(d => d.id), [...mine, 'cloudAgents']);
  delete globalThis.localStorage;
});

test('moving a working copy to the new preset order keeps each widget size, range, tall and data set', () => {
  const old = 'agentsWorking,waitingOnYou,costToday,tokensToday,stats,liveStrip,activity,recent,today'.split(',');
  const mark = { costToday: { range: 'days30' }, tokensToday: { size: 3, tall: true, dataSet: 'ds1' } };
  const items = [...old.map(id => ({ id, ...mark[id] })), ...WIDGET_IDS.filter(id => !old.includes(id)).map(id => ({ id, hidden: true }))];
  fakeStorage(new Map([[STORAGE_KEY, JSON.stringify({ version: 1, items })]]));
  const got = loadLayout();
  assert.deepEqual(got.filter(d => !d.hidden).map(d => d.id), shown('Live'));
  const by = new Map(got.map(d => [d.id, d]));
  assert.equal(by.get('costToday').range, 'days30');
  assert.equal(by.get('tokensToday').size, 3);
  assert.equal(by.get('tokensToday').tall, true);
  assert.equal(by.get('tokensToday').dataSet, 'ds1');
  delete globalThis.localStorage;
});

test('each preset keeps its edited copy, with its charts, across a reload', () => {
  const store = fakeStorage();
  store.set(SETS_KEY, JSON.stringify({ dataSets: [], charts: [{ id: 'c9', title: 'Mine', dataSet: null, metric: 'cost', by: 'model', type: 'bars' }] }));
  const edited = [{ id: 'chart:c9', size: 3 }, { id: 'models', size: 1, range: 'days90' }];
  store.set(LAYOUTS_KEY, JSON.stringify({ active: 'Cost', saved: {}, work: { Overview: edited, Bogus: edited } }));
  const { work } = loadSaved();
  assert.deepEqual(Object.keys(work), ['Overview'], 'only presets have a working copy');
  assert.equal(work.Overview[0].id, 'chart:c9');
  assert.equal(work.Overview[1].size, 1);
  delete globalThis.localStorage;
});

const good = { id: 'ds1', name: 'Canopy week', range: 'custom', from: '2026-10-01', to: '2026-10-07', project: ['Canopy'], sinceFresh: true };
const chart = { id: 'c1', title: 'Cost by model', dataSet: 'ds1', metric: 'cost', by: 'model', type: 'bars' };

test('data sets and charts round trip through storage', () => {
  const store = fakeStorage();
  store.set(SETS_KEY, JSON.stringify({ dataSets: [good], charts: [chart] }));
  assert.deepEqual(loadSets(), { dataSets: [good], charts: [chart] });
  delete globalThis.localStorage;
});

test('normalizeSets drops bad fields and rows and caps at 30', () => {
  const got = normalizeSets({
    dataSets: [
      { ...good, from: 'soon', project: ['A', '', 7, 'A'], model: 'x', bogus: 1 },
      { id: 'ds2', name: '', range: 'days7' },
      { id: 'ds3', name: 'Bad range', range: 'forever' },
      { ...good },
      ...Array.from({ length: 40 }, (_, i) => ({ id: `n${i}`, name: `n${i}`, range: 'days7' })),
    ],
    charts: [chart, { ...chart, id: 'c2', metric: 'nope' }, { ...chart, id: 'c3', dataSet: 'missing' }],
  });
  assert.equal(got.dataSets.length, 30);
  const first = got.dataSets[0];
  assert.equal(first.from, undefined);
  assert.deepEqual(first.project, ['A']);
  assert.equal(first.model, undefined);
  assert.equal(first.bogus, undefined);
  assert.equal(got.dataSets.filter(d => d.id === 'ds1').length, 1);
  assert.deepEqual(got.charts.map(c => c.id), ['c1', 'c3']);
  assert.equal(got.charts[1].dataSet, null);
  assert.deepEqual(normalizeSets('junk'), { dataSets: [], charts: [] });
});

test('a chart item is dropped without its chart and kept with it; dataSet ids survive', () => {
  const rows = [{ id: 'chart:c1', size: 3, dataSet: 'ds1' }, { id: 'models', dataSet: 'ds1' }, { id: 'chart:gone' }];
  const without = normalize(rows);
  assert.equal(without.some(i => i.id.startsWith('chart:')), false);
  const withChart = normalize(rows, new Set(['c1']));
  assert.equal(withChart[0].id, 'chart:c1');
  assert.equal(withChart[0].size, 3);
  assert.equal(withChart.some(i => i.id === 'chart:gone'), false);
  assert.equal(withChart[1].dataSet, 'ds1');
});

test('another tab switching custom layouts leaves both layouts intact here', () => {
  fakeStorage();
  const a = PRESETS.Cost(), b = PRESETS.Overview();
  const mine = { active: 'X', saved: { X: a, Y: b } };
  // The other tab switched from X to Y: it stored Y's items and Y as active.
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, items: b }));
  localStorage.setItem(LAYOUTS_KEY, JSON.stringify({ ...mine, active: 'Y' }));
  const next = saveIntoActive(loadSaved(), loadLayout());
  assert.equal(next.active, 'Y');
  assert.deepEqual(next.saved.X.filter((d) => !d.hidden).map((d) => d.id), a.filter((d) => !d.hidden).map((d) => d.id), 'X keeps its own widgets');
  assert.deepEqual(saveIntoActive(mine, loadLayout()).saved.X, loadLayout(), 'pairing the new items with the old active layout is what overwrote X');
  delete globalThis.localStorage;
});

test('saving into the active layout writes only a real change', () => {
  const l = { active: 'X', saved: { X: PRESETS.Cost() } };
  assert.equal(saveIntoActive(l, structuredClone(l.saved.X)), l);
  assert.equal(saveIntoActive({ active: 'Overview', saved: {} }, PRESETS.Cost()).saved.Overview, undefined, 'preset edits stay in the working layout');
  const edited = saveIntoActive(l, PRESETS.Overview());
  assert.deepEqual(edited.saved.X, PRESETS.Overview());
});
