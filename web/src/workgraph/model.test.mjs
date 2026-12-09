import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export * from './model.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'browser',
});
const M = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const { decode, windowSum, radiusFor, liveNodes, neighborsOf, KIND_VAR, varFor } = M;

const payload = {
  kinds: ['customer', 'project', 'output', 'hub'],
  nodes: [
    ['10 Hub/Customers/Fabrikam Labs.md', 0, 'Fabrikam Labs'],
    ['10 Hub/Projects/OPSDESK/OPSDESK.md', 1, 'OPSDESK'],
    ['20 Outputs/Daily Agenda/Daily-Agenda-2026-12-09.md', 2, 'Daily Agenda'],
    ['10 Hub/Hub.md', 3, 'Hub'],
    ['10 Hub/Customers/Contoso.md', 0, 'Contoso'],
  ],
  links: [[0, 1], [1, 2], [0, 2], [3, 0], [2, 2], [9, 1]],
  start: '2026-12-01', days: 5,
  act: [[0, 1, 0, 2, 0, 3], [2, 0, 0, 0, 4, 1]],
  n14: [6, 0, 5, 0, 0],
  aliases: { 0: ['Fabrikam', 'FL'] },
};
const m = decode(payload);
const sess = (over) => ({ status: 'working', cwd: null, content_root: null, ask: null, current_tool: null, trail: [], ...over });

test('decode nodes, kinds, folders and drops bad links', () => {
  assert.equal(m.nodes.length, 5);
  assert.equal(m.nodes[0].kind, 'customer');
  assert.equal(m.nodes[0].folder, '10 Hub/Customers');
  assert.equal(m.links.length, 4);
  assert.deepEqual([...m.degree], [3, 2, 2, 1, 0]);
  assert.equal(m.offsets[5], 8);
});

test('neighbors', () => {
  assert.deepEqual([...neighborsOf(m, 0)].sort(), [1, 2, 3]);
  assert.deepEqual([...neighborsOf(m, 4)], []);
});

test('window sums', () => {
  assert.equal(windowSum(m, 0, 4), 6);
  assert.equal(windowSum(m, 0, 2), 3);
  assert.equal(windowSum(m, 0, 4, 2), 3);
  assert.equal(windowSum(m, 0, 0), 1);
  assert.equal(windowSum(m, 2, 3, 1), 4);
  assert.equal(windowSum(m, 2, 3, 14), 4);
  assert.equal(windowSum(m, 1, 4), 0);
  assert.equal(windowSum(m, 0, 99), 6);
  assert.equal(windowSum(m, 0, -1), 0);
  assert.equal(m.n14[0], 6);
});

test('radius', () => {
  assert.equal(radiusFor(0), 3);
  assert.ok(Math.abs(radiusFor(4) - 7.4) < 1e-9);
  assert.equal(radiusFor(1e6), 22);
  assert.equal(varFor('customer'), '--cc-1');
  assert.equal(varFor('nope'), '--cc-other');
  assert.equal(KIND_VAR.hub, '--text-2');
});

test('live by file path in current_tool and trail', () => {
  const live = liveNodes([sess({ current_tool: { name: 'Edit', summary: 'Edit /Users/x/Notes/20 Outputs/Daily Agenda/Daily-Agenda-2026-12-09.md' } })], m);
  assert.deepEqual([...live], [2]);
  const viaTrail = liveNodes([sess({ trail: [{ kind: 'tool', text: 'Read C:\\v\\10 Hub\\Hub.md' }] })], m);
  assert.deepEqual([...viaTrail], [3]);
  const old = Array.from({ length: 25 }, (_, i) => ({ kind: 'tool', text: i === 0 ? 'Read 10 Hub/Hub.md' : 'Bash ls' }));
  assert.equal(liveNodes([sess({ trail: old })], m).size, 0);
});

test('live by ask title and alias, whole word', () => {
  assert.deepEqual([...liveNodes([sess({ ask: 'check the fabrikam thread' })], m)], [0]);
  assert.deepEqual([...liveNodes([sess({ ask: 'update OPSDESK board' })], m)], [1]);
  assert.equal(liveNodes([sess({ ask: 'fabrikams and opsdeskx' })], m).size, 0);
  assert.deepEqual([...liveNodes([sess({ ask: 'contoso' })], m)], [4]);
  assert.equal(liveNodes([sess({ ask: 'FL' })], m).size, 0, 'names under 4 chars skipped');
});

test('live by cwd, only unique folders, and only working or waiting', () => {
  assert.deepEqual([...liveNodes([sess({ cwd: '/Users/x/Notes/10 Hub/Projects/OPSDESK' })], m)], [1]);
  assert.deepEqual([...liveNodes([sess({ content_root: '/v/10 Hub/Projects/OPSDESK/', status: 'waiting' })], m)], [1]);
  assert.equal(liveNodes([sess({ cwd: '/v/10 Hub/Customers' })], m).size, 0, 'shared folder names no one');
  assert.equal(liveNodes([sess({ ask: 'fabrikam', status: 'idle' })], m).size, 0);
});
