import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueKeys, titleMatch, pickIssue } from './connectors/linearPick.ts';

const mk = (identifier, title = identifier) => ({ id: identifier, identifier, title, url: `u/${identifier}` });
const known = { 'ENG-1': mk('ENG-1'), 'ENG-2': mk('ENG-2'), 'ENG-3': mk('ENG-3') };
const lookup = async (k) => known[k] ?? null;
const assigned = async () => [mk('ENG-9', 'Fix login redirect loop')];

test('issueKeys uppercases, dedupes and keeps order', () => {
  assert.deepEqual(issueKeys('feature/eng-123-fix'), ['ENG-123']);
  assert.deepEqual(issueKeys('see ENG-2 and eng-2, then ABC-10'), ['ENG-2', 'ABC-10']);
  assert.deepEqual(issueKeys('nothing here'), []);
});

test('order: linked beats branch beats chat beats title', async () => {
  const base = { branch: 'feature/eng-2-x', texts: ['ENG-3'], title: 'Fix login redirect loop', lookup, assigned };
  assert.equal((await pickIssue({ ...base, linked: known['ENG-1'] })).source, 'linked');
  const b = await pickIssue(base);
  assert.deepEqual([b.source, b.issue.identifier], ['branch', 'ENG-2']);
  const c = await pickIssue({ ...base, branch: 'main' });
  assert.deepEqual([c.source, c.issue.identifier], ['chat', 'ENG-3']);
  const t = await pickIssue({ ...base, branch: 'main', texts: [] });
  assert.deepEqual([t.source, t.issue.identifier], ['title', 'ENG-9']);
});

test('unresolved keys are skipped', async () => {
  const r = await pickIssue({ branch: 'main', texts: ['uses UTF-8 and SHA-256, ENG-1'], lookup, assigned });
  assert.equal(r.issue.identifier, 'ENG-1');
  assert.equal(await pickIssue({ texts: ['UTF-8'], lookup, assigned: async () => [] }), null);
});

test('no match returns null and does not load assigned without a title', async () => {
  let called = false;
  assert.equal(await pickIssue({ lookup, assigned: async () => { called = true; return []; } }), null);
  assert.equal(called, false);
});

test('title threshold', () => {
  const issues = [mk('A-1', 'Fix login redirect loop'), mk('A-2', 'Billing export')];
  assert.equal(titleMatch('login redirect loop on Safari', issues).identifier, 'A-1');
  assert.equal(titleMatch('login page colors', issues), null);
  assert.equal(titleMatch('', issues), null);
});
