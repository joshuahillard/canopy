import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { normalizeEvent, sessionHandoff } from './api.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { normalizeEvent, sessionHandoff } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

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
