import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareSemver, isNewer, whatsNew, nextAppUpdate, firstLine } from './logic.ts';

test('semver compare', () => {
  assert.ok(isNewer('1.10.0', '1.9.9'));
  assert.ok(!isNewer('1.2.3', '1.2.3'));
  assert.ok(isNewer('1.2.3', '1.2.3-beta.1'));
  assert.ok(isNewer('v2.0.0', '1.9.0'));
  assert.ok(compareSemver('1.0.0-alpha.2', '1.0.0-alpha.10') < 0);
  assert.equal(compareSemver('nope', '1.0.0'), null);
  assert.ok(!isNewer('nope', '1.0.0'));
});

test('what is new since the last notes seen', () => {
  assert.deepEqual(whatsNew('0.2.9', '0.2.7', true), { show: '0.2.9', since: '0.2.7', record: null });
  assert.deepEqual(whatsNew('0.2.9', '0.2.9', true), { show: null, since: null, record: null });
  assert.deepEqual(whatsNew('0.2.9', null, true), { show: '0.2.9', since: '0.2.3', record: null });
  assert.deepEqual(whatsNew('0.2.9', null, false), { show: null, since: null, record: '0.2.9' });
  assert.deepEqual(whatsNew(null, '0.2.7', true), { show: null, since: null, record: null });
});

test('app update state', () => {
  let s = { status: 'idle' };
  s = nextAppUpdate(s, 'start'); assert.equal(s.status, 'updating');
  s = nextAppUpdate(s, 'timeout'); assert.equal(s.status, 'stalled');
  s = nextAppUpdate(s, 'retry'); assert.equal(s.status, 'updating');
  assert.equal(nextAppUpdate({ status: 'idle' }, 'timeout').status, 'idle');
});

test('first line of notes', () => {
  assert.equal(firstLine('## Faster start\n\nmore'), 'Faster start');
  assert.equal(firstLine(undefined), '');
  assert.equal(firstLine('### New\n- Follow workers\n### Fixed\n- x'), 'Follow workers');
});

test('a dismissed harness update stays hidden until a newer version appears', async () => {
  const { visibleHarness } = await import('./logic.ts');
  const ups = [{ id: 'claude', latest: '2.1.0' }, { id: 'codex', latest: '0.9.0' }];
  assert.deepEqual(visibleHarness(ups, ['claude@2.1.0']).map((u) => u.id), ['codex']);
  assert.deepEqual(visibleHarness([{ id: 'claude', latest: '2.2.0' }], ['claude@2.1.0']).map((u) => u.id), ['claude']);
});
