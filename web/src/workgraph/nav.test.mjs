import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export * from './model.ts'; export * from './nav.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{
    name: 'route-stub',
    setup(b) {
      b.onResolve({ filter: /infra\/route$/ }, () => ({ path: 'route-stub', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const setInfraParams = () => {}; export const useInfraParams = () => new URLSearchParams();', loader: 'js' }));
    },
  }],
  external: ['react'],
});
const dir = fileURLToPath(new URL('.', import.meta.url));
const file = `${dir}.nav-test-bundle.mjs`;
const { writeFileSync, rmSync } = await import('node:fs');
writeFileSync(file, bundle.outputFiles[0].text);
const N = await import(pathToFileURL(file).href);
rmSync(file);
const { decode, readNav, neighborhood, visibleMask, hottest, obsidianUri, searchNotes, lensMask } = N;

// Chain 0-1-2-3-4, plus 5 linked to 2. Node 6 is isolated.
const m = decode({
  kinds: ['customer', 'project', 'hub'],
  nodes: [['a/Alpha.md', 0, 'Alpha'], ['a/Beta.md', 1, 'Beta'], ['b/Gamma.md', 2, 'Gamma'], ['b/Delta.md', 0, 'Delta'], ['c/Eps ilon.md', 1, 'Epsilon'], ['c/Zeta.md', 2, 'Zeta'], ['d/Alphabet.md', 0, 'Alphabet']],
  links: [[0, 1], [1, 2, 1], [2, 3], [3, 4], [5, 2]],
  start: '2026-12-01', days: 2, act: [], n14: [1, 5, 5, 0, 0, 0, 0],
  dayNodes: { '2026-12-01': [3, 4] },
});
const P = (s) => new URLSearchParams(s);

test('hottest', () => {
  assert.equal(hottest(m), 2, 'n14 tie broken by degree (3 vs 2)');
});

test('readNav defaults per variant', () => {
  const b = readNav(P(''), m);
  assert.deepEqual([b.variant, b.note, b.local, b.depth, b.day, b.q, b.zoom], ['b', null, false, 1, null, '', null]);
  const a = readNav(P('nav=a'), m);
  assert.deepEqual([a.variant, a.note, a.local, a.depth], ['a', 2, true, 1]);
  assert.equal(readNav(P('nav=a&gdepth=0'), m).local, false);
  const d = readNav(P('nav=a&gnote=a/Beta.md&gdepth=3'), m);
  assert.deepEqual([d.note, d.local, d.depth], [1, true, 3]);
  assert.equal(readNav(P('gdepth=2'), m).local, true);
});

test('readNav parses hide, day, q, zoom and ignores bad values', () => {
  const s = readNav(P('ghide=hub,project&gday=2026-12-01&gq=x&gz=1.5,10,-20&gnote=nope.md'), m);
  assert.deepEqual([...s.hide], ['hub', 'project']);
  assert.deepEqual([s.day, s.q, s.zoom, s.note], ['2026-12-01', 'x', [1.5, 10, -20], null]);
  assert.equal(readNav(P('gz=1,2'), m).zoom, null);
  assert.equal(readNav(P('gz=a,b,c'), m).zoom, null);
});

test('neighborhood hops', () => {
  assert.deepEqual([...neighborhood(m, 2, 1)], [0, 2, 1, 2, 0, 2, 0]);
  assert.deepEqual([...neighborhood(m, 0, 3)], [1, 2, 3, 4, 0, 4, 0]);
});

test('visibleMask is null when nothing filters', () => {
  assert.equal(visibleMask(m, readNav(P(''), m)), null);
  assert.equal(visibleMask(m, readNav(P('gdepth=1'), m)), null, 'local without a note filters nothing');
});

test('visibleMask combines hide, day and local and keeps the selected note', () => {
  assert.deepEqual([...visibleMask(m, readNav(P('ghide=hub'), m))], [1, 1, 0, 1, 1, 0, 1]);
  assert.deepEqual([...visibleMask(m, readNav(P('gday=2026-12-01&gnote=a/Alpha.md'), m))], [1, 0, 0, 1, 1, 0, 0]);
  assert.deepEqual([...visibleMask(m, readNav(P('gday=1999-01-01'), m))], [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([...visibleMask(m, readNav(P('gnote=b/Gamma.md&gdepth=1'), m))], [0, 1, 1, 1, 0, 1, 0]);
  assert.deepEqual([...visibleMask(m, readNav(P('gnote=b/Gamma.md&gdepth=1&ghide=hub'), m))], [0, 1, 1, 1, 0, 0, 0], 'selected stays though hidden');
  assert.deepEqual([...visibleMask(m, readNav(P('nav=a&gday=2026-12-01&ghide=customer'), m))], [0, 0, 1, 0, 0, 0, 0], 'variant a default note, day and hide');
});

test('obsidianUri encodes vault and path without .md', () => {
  assert.equal(obsidianUri('My Vault', '10 Hub/A&B.md'), 'obsidian://open?vault=My%20Vault&file=10%20Hub%2FA%26B');
});

test('searchNotes ranks title prefix, title contains, then path', () => {
  assert.deepEqual(searchNotes(m, 'alpha', 10), [0, 6]);
  assert.deepEqual(searchNotes(m, 'pha', 10), [0, 6]);
  assert.deepEqual(searchNotes(m, 'c/', 10), [4, 5]);
  assert.deepEqual(searchNotes(m, 'alpha', 1), [0]);
  assert.deepEqual(searchNotes(m, '  ', 5), []);
  assert.deepEqual(searchNotes(m, 'zzz', 5), []);
});

test('readNav reads the attention lens', () => {
  assert.equal(readNav(P(''), m).attn, false);
  assert.equal(readNav(P('glens=attn'), m).attn, true);
  assert.equal(readNav(P('glens=other'), m).attn, false);
});

test('lensMask shows every flagged note plus the selection, whatever the mask', () => {
  const flagged = { ...m, attnList: [0, 3, 4] };
  const nav = readNav(P('glens=attn'), m);
  assert.deepEqual([...lensMask(flagged, null, nav)], [1, 0, 0, 1, 1, 0, 0]);
  assert.deepEqual([...lensMask(flagged, Uint8Array.from([1, 1, 1, 0, 1, 1, 1]), nav)], [1, 0, 0, 1, 1, 0, 0]);
  assert.deepEqual([...lensMask(flagged, null, { ...nav, note: 6 })], [1, 0, 0, 1, 1, 0, 1]);
  const off = readNav(P(''), m);
  assert.equal(lensMask(flagged, null, off), null);
  const mask = Uint8Array.from([1, 1, 1, 1, 1, 1, 1]);
  assert.equal(lensMask(flagged, mask, off), mask);
});
