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
test('a chat shows only under the closest project when folders nest', async () => {
  const { inClosestProject } = await import('./projectMatch.ts');
  const desk = { id: 'd', name: 'Daily Desk', host: 'MAC', sp: { folder: '/Users/j/Work/Vault' } };
  const ceops = { id: 'c', name: 'CEOPS', host: 'MAC', sp: { folder: '/Users/j/Work/Vault/10 Hub/Projects/CEOPS' } };
  const all = [desk, ceops];
  const at = (root) => ({ host: 'MAC', project: 'x', cwd: '/Users/j/Work', root });
  assert.equal(inClosestProject(at('/Users/j/Work/Vault/10 Hub/Projects/CEOPS'), ceops, all), true);
  assert.equal(inClosestProject(at('/Users/j/Work/Vault/10 Hub/Projects/CEOPS'), desk, all), false);
  assert.equal(inClosestProject(at('/Users/j/Work/Vault'), desk, all), true);
  assert.equal(inClosestProject(at('/Users/j/Work/Vault'), ceops, all), false);
});

test('a project with no folder matches whole folder names, not part of one', () => {
  const dev = { id: 'd', name: 'dev' };
  const at = (cwd, project = 'x') => ({ host: 'MAIN-PC', project, cwd, root: null });
  assert.equal(inProject(at('C:/Users/joshb/Developer/josh/canopy'), dev), false);
  assert.equal(inProject(at('C:\\Users\\joshb\\dev\\canopy'), dev), true);
  assert.equal(inProject(at('/home/j/src', 'Dev'), dev), true);
  assert.equal(inProject(at('C:/Users/joshb/Documents/Library Nook'), { id: 'n', name: 'Library Nook' }), true);
});

test('a folderless topic project holds the chats filed under its name, on any machine', () => {
  const topic = { id: 't', name: 'Zendesk Self-Service', host: 'MAIN-PC', sp: { folder: null, topic: { keywords: ['zendesk'] } } };
  assert.equal(inProject({ ...row('/a', null), project: 'zendesk self-service' }, topic), true);
  assert.equal(inProject({ ...row('/a', null), host: 'STREAM-PC', project: 'Zendesk Self-Service' }, topic), true);
  assert.equal(inProject(row('/a', null), topic), false);
});
test('a chat filed under a topic project shows only there and the topic project is a move choice', async () => {
  const { inOwnProject, projectChoices } = await import('./projectMatch.ts');
  const vault = { id: 'v', name: 'Vault', host: 'MAC', sp: { folder: '/Users/j/Work/Vault' } };
  const zen = { id: 'z', name: 'Zendesk Self-Service', host: 'MAC', sp: { folder: null, topic: { keywords: ['zendesk'] } } };
  const all = [vault, zen];
  const r = { host: 'MAC', project: 'Zendesk Self-Service', cwd: '/Users/j/Work/Vault', root: '/Users/j/Work/Vault' };
  assert.equal(inOwnProject(r, zen, all), true);
  assert.equal(inOwnProject(r, vault, all), false);
  assert.equal(inOwnProject({ ...r, project: 'Vault' }, vault, all), true);
  assert.deepEqual(projectChoices(all, 'MAC'), [{ name: 'Vault', folder: '/Users/j/Work/Vault' }, { name: 'Zendesk Self-Service', folder: null }]);
});
