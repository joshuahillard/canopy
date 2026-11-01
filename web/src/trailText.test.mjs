import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullTrailText } from './trailText.ts';

test('say uses full text and the clipped Stop message is dropped', () => {
  const long = 'x'.repeat(900);
  const trail = [
    { ts: 't1', kind: 'ask', text: 'hi' },
    { ts: 't2', kind: 'say', text: long.slice(0, 500) },
    { ts: 't3', kind: 'message', text: long.slice(0, 500) },
  ];
  const out = fullTrailText(trail, new Map([['t2', long]]));
  assert.deepEqual(out.map(t => [t.kind, t.text.length]), [['ask', 2], ['say', 900]]);
});

test('message with no matching say is kept', () => {
  const out = fullTrailText([{ ts: 't', kind: 'message', text: 'only' }], new Map());
  assert.equal(out.length, 1);
});
