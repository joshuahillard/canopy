import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failed, cleanType } from './live.ts';

const w = (last_message) => ({ last_message });

test('a report that opens with a failure marks the worker failed', () => {
  for (const m of ['Build failed on tsc', 'Failed: tests could not run', 'Error: ENOENT', 'Blocked: needs a key', 'Could not find the file', 'I was unable to run the tests', 'The build errored']) {
    assert.equal(failed(w(m)), true, m);
  }
});

test('a finished report that only mentions failure words later is not a failure', () => {
  for (const m of [
    'Added error handling to the API client and updated the tests.',
    'Fixed the failed login test. All pass.',
    'Done. The old code could not handle empty input, so I added a guard.',
    'Shipped the model. Tests pass.',
    null,
  ]) assert.equal(failed(w(m)), false, String(m));
});

test('cleanType of punctuation only does not throw', () => {
  assert.equal(cleanType('-'), 'Worker');
  assert.equal(cleanType('  '), 'Worker');
  assert.equal(cleanType('foreman-worker'), 'Foreman worker');
});
