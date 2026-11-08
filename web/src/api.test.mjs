import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { normalizeEvent, sessionHandoff, listDirs } from './api.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { normalizeEvent, sessionHandoff, listDirs } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('thinking and queued events are not read as permission answers', () => {
  for (const type of ['thinking', 'thinking_delta', 'queued']) assert.equal(normalizeEvent({ type, text: 'x' }), null, type);
  assert.deepEqual(normalizeEvent({ type: 'permission_response', ts: 't', requestId: 'r1', allow: true }), { type: 'permission_answer', ts: 't', requestId: 'r1', allow: true });
});

test('moving a chat to another PC waits for the server with no browser timeout', async () => {
  let init;
  globalThis.fetch = async (_url, i) => { init = i; return { ok: true, text: async () => JSON.stringify({ id: 'n1' }) }; };
  await sessionHandoff({ to: 'STREAM-PC', id: 'a1' });
  assert.equal(init.signal, undefined);
});

test('a failed request shows the server error text, not the raw JSON body', async () => {
  const reply = (status, text) => { globalThis.fetch = async () => ({ ok: false, status, statusText: 'Bad', text: async () => text }); };
  reply(400, '{"error":"no such chat"}');
  await assert.rejects(listDirs('x'), (e) => e.message === 'no such chat' && e.status === 400);
  reply(502, 'upstream down');
  await assert.rejects(listDirs('x'), (e) => e.message === 'upstream down');
  reply(500, '');
  await assert.rejects(listDirs('x'), (e) => e.message === '500 Bad');
});

test('a failed handoff with an empty body shows the status fallback', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 502, text: async () => '' });
  await assert.rejects(sessionHandoff({ to: 'STREAM-PC', id: 'a1' }), (e) => e.message === 'Handoff failed: 502');
});
