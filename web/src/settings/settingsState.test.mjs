import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('Connections clears its error after a later successful load', () => {
  assert.match(src('./Connections.tsx'), /setMachines\(s\.machines\); setHealth\(h\); setError\(''\);/);
});

test('Phone clears its error after a later successful load', () => {
  assert.match(src('./Phone.tsx'), /setHost\(r\.data\.host\); setPhones\(r\.data\.phones\); setError\(''\); return r\.data\.phones\.length;/);
});

test('Plugins disables every action while any action runs', () => {
  const p = src('./Plugins.tsx');
  assert.doesNotMatch(p, /(?<!aria-)busy=\{busy === p\.id\}/);
  assert.doesNotMatch(p, /disabled=\{busy === p\.id\}/);
  assert.equal(p.match(/disabled=\{!!busy\}/g)?.length, 3);
  assert.match(p, /busy=\{!!busy\}/);
  assert.match(p, /\{busy === p\.id \? 'Working\.\.\.' : 'Update'\}/);
  assert.match(p, /\{busy === p\.id \? 'Installing\.\.\.' : 'Install'\}/);
});

test('Plugins act() returns early while another action runs', () => {
  assert.match(src('./Plugins.tsx'), /const act = async [^\n]*\{\n\s+if \(running\.current\) return;\n\s+running\.current = true;/);
});

test('Motion follows the OS reduced-motion setting until a choice is saved', () => {
  const p = src('../Settings.tsx');
  assert.match(p, /const motionOf = \(m\?: 'full' \| 'reduced'\) => m \?\? \(.*prefers-reduced-motion: reduce.*\? 'reduced' : 'full'\);/);
  assert.match(p, /toggle\('nk-reduce-motion', motionOf\(s\.motion\) === 'reduced'\)/);
  assert.match(p, /value=\{motionOf\(settings\.motion\)\}/);
});
