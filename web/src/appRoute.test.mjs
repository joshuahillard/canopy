import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.location = { search: '', pathname: '/' };
const calls = [];
globalThis.history = {
  replaceState: (_s, _t, url) => { calls.push(['replace', url]); location.search = url; },
  pushState: (_s, _t, url) => { calls.push(['push', url]); location.search = url; },
};
const bundle = await build({
  stdin: { contents: "export { parseRoute, buildSearch, syncUrl, unknownView, windowTitle } from './appRoute.ts'; export { openProjectPage } from './canopies/route.ts'; export { openAutomations } from './automationsRoute.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.css': 'empty' },
});
const { parseRoute, buildSearch, syncUrl, unknownView, windowTitle, openProjectPage, openAutomations } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('boot sync leaves a page deep link alone (Canopy with id and mode, Board, Inbox, Automations, Breeze, Forest)', () => {
  store.set('canopy.nav', 'MAIN-PC:s1');
  for (const search of ['?view=canopy&id=garden&mode=automations', '?view=canopy&project=C%3A%2Fwork', '?view=board', '?view=inbox&tab=linear', '?view=automations', '?view=breeze', '?view=forest', '?view=github']) {
    location.search = search;
    calls.length = 0;
    syncUrl(parseRoute(), false);
    assert.deepEqual(calls, [], search);
    assert.equal(location.search, search);
  }
});

test('shell routes round-trip through the URL', () => {
  for (const search of ['?view=home', '?view=dashboard', '?view=settings&section=archive', '?view=chats&project=demo', '?chat=MAIN-PC%3As1', '?view=settings&section=github', '?view=settings&section=general&chat=MAIN-PC%3As1']) {
    location.search = search;
    assert.equal(`?${buildSearch(parseRoute())}`, search);
  }
});

test('a pushed shell route still replaces a page URL', () => {
  location.search = '?view=canopy&id=garden';
  calls.length = 0;
  syncUrl({ active: 'MAIN-PC:s1', dashboard: false, listFilter: 'all', settingsOpen: false, settingsSection: null }, true);
  assert.deepEqual(calls, [['push', '?chat=MAIN-PC%3As1']]);
});

test('dashboard parses from ?view=dashboard only', () => {
  for (const [search, dashboard] of [['?view=dashboard', true], ['?view=home', false], ['', false]]) {
    location.search = search;
    const r = parseRoute();
    assert.equal(r.active, 'home');
    assert.equal(r.dashboard, dashboard, search);
  }
});

test('?view=archived opens Settings on the archive section', () => {
  location.search = '?view=archived';
  const r = parseRoute();
  assert.equal(r.settingsOpen, true);
  assert.equal(r.settingsSection, 'archive');
  syncUrl(r, false);
  assert.equal(location.search, '?view=settings&section=archive');
});

test('syncUrl passes state to the history call', () => {
  location.search = '?view=home';
  let seen;
  const push = history.pushState;
  history.pushState = (s, _t, url) => { seen = s; location.search = url; };
  syncUrl({ active: 'home', dashboard: false, listFilter: 'all', settingsOpen: true, settingsSection: 'general' }, true, { settings: 1 });
  history.pushState = push;
  assert.deepEqual(seen, { settings: 1 });
});

test('unknownView flags only values no route reads', () => {
  for (const v of ['', '?view=home', '?view=dashboard', '?view=automations', '?view=customers', '?view=audit', '?view=github']) assert.equal(unknownView(v), false, v);
  assert.equal(unknownView('?view=nope'), true);
});

test('window titles name every page, and Settings wins', () => {
  const base = { settingsOpen: false };
  const cases = [
    [{ page: 'home' }, 'New chat'], [{ page: 'dashboard' }, 'Dashboard'], [{ page: 'chat', chatLabel: 'Fix bug' }, 'Fix bug'],
    [{ page: 'board' }, 'Board'], [{ page: 'inbox' }, 'Inbox'], [{ page: 'automations' }, 'Seasons'], [{ page: 'customers' }, 'Customers'],
    [{ page: 'breeze' }, 'Breeze'], [{ page: 'forest' }, 'Forest'], [{ page: 'infra' }, 'Infrastructure'], [{ page: 'canopy', canopyName: 'Garden' }, 'Garden'],
    [{ page: 'project', projectName: 'Demo' }, 'Demo'], [{ page: 'project' }, 'Project'], [{ page: 'audit' }, 'Audit'], [{ page: 'notfound' }, 'Not found'],
    [{ page: 'board', settingsOpen: true }, 'Settings'],
  ];
  for (const [o, name] of cases) assert.equal(windowTitle({ ...base, ...o }), `${name} - Canopy`);
});

test('opening Seasons pushes ?view=automations once, with no Canopy redirect', () => {
  location.search = '?view=home';
  calls.length = 0;
  openAutomations();
  openAutomations();
  assert.deepEqual(calls, [['push', '?view=automations']]);
});

test('a project page opens with one history entry', () => {
  location.search = '?view=home';
  calls.length = 0;
  openProjectPage('C:/work');
  assert.equal(calls.length, 1);
  assert.match(location.search, /view=canopy&project=/);
});
