import { register } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

// The sources import each other without extensions; let node find .ts and .tsx.
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(s, c, next) {
  try { return await next(s, c); } catch (e) {
    if (!s.startsWith('.')) throw e;
    for (const x of ['.ts', '.tsx']) { try { return await next(s + x, c); } catch {} }
    throw e;
  }
}`));
globalThis.location = { search: '', hostname: 'localhost', protocol: 'http:', host: 'localhost' };
const { normalizeEvent } = await import('./api.ts');
const { applyPermission, pendingOf } = await import('./useSession.ts');

const toolUse = { kind: 'tool', key: 'k1', ts: 't', id: 'tu1', name: 'Edit', input: { file_path: 'a.ts' }, result: null };
const request = { type: 'permission_request', requestId: 'r1', toolName: 'Edit', input: { file_path: 'a.ts' }, toolUseId: 'tu1' };
const run = (items, ...raws) => { for (const raw of raws) applyPermission(items, normalizeEvent(raw)); return items; };

test('normalize carries toolUseId and maps permission_response to an answer', () => {
  assert.equal(normalizeEvent(request).toolUseId, 'tu1');
  assert.deepEqual(normalizeEvent({ type: 'permission_response', requestId: 'r1', allow: true, ts: 'x' }), { type: 'permission_answer', ts: 'x', requestId: 'r1', allow: true });
  assert.equal(normalizeEvent({ type: 'permission_response', requestId: 'r1', allow: false }).allow, false);
});

test('request lands on its tool call, then Allow and Deny settle it', () => {
  const items = run([{ ...toolUse }], request);
  assert.equal(items.length, 1);
  assert.equal(items[0].permission.state, 'pending');
  assert.equal(pendingOf(items).requestId, 'r1');
  run(items, { type: 'permission_response', requestId: 'r1', allow: true });
  assert.equal(items[0].permission.state, 'allowed');
  assert.equal(pendingOf(items), null);
  const denied = run([{ ...toolUse }], request, { type: 'permission_response', requestId: 'r1', allow: false });
  assert.equal(denied[0].permission.state, 'denied');
});

test('a request with no tool item gets its own item', () => {
  const items = run([], request);
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'tu1');
  assert.equal(items[0].permission.state, 'pending');
  const noId = run([], { ...request, toolUseId: undefined });
  assert.equal(noId[0].id, 'r1');
});

test('cancel and result settle pending requests as cancelled', () => {
  const a = run([{ ...toolUse }], request, { type: 'permission_cancel', requestId: 'r1' });
  assert.equal(a[0].permission.state, 'cancelled');
  assert.equal(pendingOf(a), null);
  const b = run([{ ...toolUse }], request, { type: 'result', isError: false });
  assert.equal(b[0].permission.state, 'cancelled');
});

test('replaying a logged event list ends in Allowed', () => {
  const log = [
    { type: 'tool_use', id: 'tu1', name: 'Edit', input: {} },
    request,
    { type: 'permission_response', requestId: 'r1', allow: true },
    { type: 'tool_result', toolUseId: 'tu1', content: 'ok' },
    { type: 'result', isError: false },
  ];
  const items = [];
  for (const raw of log) {
    const ev = normalizeEvent(raw);
    if (ev.type === 'tool_use') items.push({ ...toolUse, id: ev.id });
    else applyPermission(items, ev);
  }
  assert.equal(items.length, 1);
  assert.equal(items[0].permission.state, 'allowed');
});
