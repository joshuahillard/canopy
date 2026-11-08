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
  stdin: { contents: "export { parseRoute, buildSearch, syncUrl } from './appRoute.ts'; export { openCanopy } from './canopies/route.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.css': 'empty' },
});
const { parseRoute, buildSearch, syncUrl, openCanopy } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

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
  for (const search of ['?view=home', '?view=archived', '?view=chats&project=demo', '?chat=MAIN-PC%3As1', '?view=settings&section=github', '?view=settings&section=general&chat=MAIN-PC%3As1']) {
    location.search = search;
    assert.equal(`?${buildSearch(parseRoute())}`, search);
  }
});

test('a pushed shell route still replaces a page URL', () => {
  location.search = '?view=canopy&id=garden';
  calls.length = 0;
  syncUrl({ active: 'MAIN-PC:s1', listFilter: 'all', settingsOpen: false, settingsSection: null }, true);
  assert.deepEqual(calls, [['push', '?chat=MAIN-PC%3As1']]);
});

test('migrating the legacy automations URL replaces it instead of pushing', () => {
  location.search = '?view=automations';
  calls.length = 0;
  openCanopy('garden', 'automations', true);
  assert.deepEqual(calls, [['replace', location.search]]);
  assert.match(location.search, /view=canopy/);
});
