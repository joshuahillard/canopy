import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareSemver, isNewer, parsePending, resolvePending, nextAppUpdate, firstLine } from './logic.ts';

test('semver compare', () => {
  assert.ok(isNewer('1.10.0', '1.9.9'));
  assert.ok(!isNewer('1.2.3', '1.2.3'));
  assert.ok(isNewer('1.2.3', '1.2.3-beta.1'));
  assert.ok(isNewer('v2.0.0', '1.9.0'));
  assert.ok(compareSemver('1.0.0-alpha.2', '1.0.0-alpha.10') < 0);
  assert.equal(compareSemver('nope', '1.0.0'), null);
  assert.ok(!isNewer('nope', '1.0.0'));
});

test('pending update resolution', () => {
  assert.deepEqual(parsePending('{"from":"1.0.0","to":"1.1.0"}'), { from: '1.0.0', to: '1.1.0' });
  assert.equal(parsePending('garbage'), null);
  assert.equal(parsePending(null), null);
  const p = { from: '1.0.0', to: '1.1.0' };
  assert.deepEqual(resolvePending(p, '1.1.0'), { updatedTo: '1.1.0', clearPending: true });
  assert.deepEqual(resolvePending(p, '1.0.0'), { updatedTo: null, clearPending: false });
  assert.deepEqual(resolvePending(null, '1.1.0'), { updatedTo: null, clearPending: false });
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
