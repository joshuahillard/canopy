import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inProject } from './projectMatch.ts';

const p = { id: 'a', name: 'Canopy', host: 'MAIN-PC', sp: { folder: 'C:/Users/joshb/Documents/Personal/canopy' } };
const row = (cwd, root) => ({ host: 'MAIN-PC', project: 'x', cwd, root });

test('root wins over cwd', () => {
  assert.equal(inProject(row('C:/Users/joshb/Documents/Library Nook', 'C:/Users/joshb/Documents/Personal/canopy'), p), true);
});
test('cwd is used when no root', () => {
  assert.equal(inProject(row('C:/Users/joshb/Documents/Personal/canopy/web', null), p), true);
  assert.equal(inProject(row('C:/Users/joshb/Documents/Library Nook', null), p), false);
});
test('an imported project matches chats only on its own host', () => {
  const nook = { id: 'mc-1', name: 'Library Nook on STREAM-PC', host: 'STREAM-PC', sp: { monocode: true, folder: 'C:/Users/Josh/Documents/Library Nook', folders: { 'STREAM-PC': 'C:/Users/Josh/Documents/Library Nook' } } };
  const at = (host, cwd) => ({ host, project: 'x', cwd, root: null });
  assert.equal(inProject(at('STREAM-PC', 'C:/Users/Josh/Documents/Library Nook'), nook), true);
  assert.equal(inProject(at('MAIN-PC', 'C:/Users/Josh/Documents/Library Nook'), nook), false);
});
