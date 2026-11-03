import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainText, toolPhrase, toolPhraseNow, cleanType, fullWorkerName } from './canopy/live.ts';

test('live helpers accept null text from a replayed event', () => {
  assert.equal(plainText(null), '');
  assert.equal(plainText(undefined), '');
  assert.equal(cleanType(null), 'Worker');
  assert.equal(typeof toolPhrase('Bash', null), 'string');
  assert.equal(typeof toolPhraseNow(undefined, null), 'string');
  assert.equal(fullWorkerName({ agent_type: 'general-purpose', description: null, reason: null }), 'Worker');
});
