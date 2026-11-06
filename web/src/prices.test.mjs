import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costOf, isPriced } from './prices.ts';

const million = { input: 1e6 };

test('a [1m] model id is priced at its base model rates', () => {
  assert.equal(costOf('claude-opus-5-5[1m]', million), costOf('claude-opus-5-5', million));
  assert.equal(costOf('claude-opus-5-5[1m]', million), 4);
});

test('Fable 5.1 has its own price instead of the Sonnet fallback', () => {
  assert.equal(isPriced('claude-fable-5-1'), true);
  assert.equal(costOf('claude-fable-5-1', { input: 1e6, output: 1e6 }), 60);
  assert.equal(costOf('unknown-model', million), costOf('claude-sonnet-5-5', million));
});
