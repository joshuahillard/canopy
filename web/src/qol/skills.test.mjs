import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchSkills } from './skills.ts';

const list = [
  { name: 'ceops-foreman', description: 'Work a ticket', group: 'Foreman' },
  { name: 'humanizer', description: 'Remove AI writing; foreman style', group: 'Skills' },
  { name: 'foreman:onboard', description: 'Plan onboarding', group: 'Foreman' },
  { name: 'compact', description: 'Shrink context', group: 'Commands' },
];

test('prefix matches on name come before substring matches', () => {
  assert.deepEqual(matchSkills(list, 'foreman').map((s) => s.name), ['foreman:onboard', 'ceops-foreman', 'humanizer']);
});

test('an empty query keeps every skill in order', () => {
  assert.equal(matchSkills(list, '').length, 4);
});

test('no match returns nothing', () => {
  assert.deepEqual(matchSkills(list, 'zzz'), []);
});
