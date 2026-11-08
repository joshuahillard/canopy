import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forestReply, personColor } from './view.ts';

test('forestReply returns the view for an ok reply', () => {
  assert.deepEqual(forestReply({ ok: true, data: { linked: false } }), { view: { linked: false } });
});

test('forestReply treats a failed reply body as an error, not a view', () => {
  const r = forestReply({ ok: false, data: { error: 'x' }, error: 'x' });
  assert.equal(r.error, 'x');
  assert.equal(r.view, undefined);
});

test('forestReply falls back to a default error when ok has no data', () => {
  assert.equal(forestReply({ ok: true, data: null }).error, 'Could not reach Canopy.');
});

test('personColor picks by member position and wraps', () => {
  const members = Array.from({ length: 9 }, (_, i) => ({ id: 'm' + i }));
  assert.equal(personColor(members, 'm0'), 'var(--working)');
  assert.equal(personColor(members, 'm1'), 'var(--model-codex)');
  assert.equal(personColor(members, 'm8'), 'var(--working)');
});

test('personColor gives a former member the quiet color', () => {
  assert.equal(personColor([{ id: 'a' }], 'gone'), 'var(--text-quiet)');
});
