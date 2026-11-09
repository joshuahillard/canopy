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

const pollStore = async () => (await import(`data:text/javascript;base64,${Buffer.from((await build({
  stdin: { contents: "export { sharedPollStore } from './api.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' }, loader: { '.css': 'empty' },
})).outputFiles[0].text).toString('base64')}`)).sharedPollStore;

test('a refresh asked for while a poll is in flight discards that poll and fetches again', async () => {
  const sharedPollStore = await pollStore();
  globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const replies = [];
  const load = () => new Promise((resolve) => replies.push(resolve));
  const store = sharedPollStore('/api/test-stale', 60_000, load);
  const poll = store.refresh();
  const after = store.refresh();
  assert.equal(store.refresh(), after);
  replies[0]('old');
  await poll;
  assert.equal(store.getSnapshot(), null);
  await new Promise((r) => setTimeout(r, 0));
  replies[1]('new');
  await after;
  assert.equal(store.getSnapshot(), 'new');
  assert.equal(replies.length, 2);
});

test('a refresh put off while the tab is hidden runs as soon as the tab shows again', async () => {
  const sharedPollStore = await pollStore();
  let onShow;
  globalThis.document = { hidden: false, addEventListener(_, f) { onShow = f; }, removeEventListener() {} };
  const replies = [];
  const store = sharedPollStore('/api/test-hidden', 60_000, () => new Promise((resolve) => replies.push(resolve)));
  store.subscribe(() => {});
  const after = store.refresh();
  globalThis.document.hidden = true;
  replies[0]('old');
  await after;
  assert.equal(replies.length, 1);
  globalThis.document.hidden = false;
  onShow();
  assert.equal(replies.length, 2);
});

test('a refresh put off while hidden runs when its poll ends, if the tab showed again during that poll', async () => {
  const sharedPollStore = await pollStore();
  let onShow;
  globalThis.document = { hidden: false, addEventListener(_, f) { onShow = f; }, removeEventListener() {} };
  const replies = [];
  const store = sharedPollStore('/api/test-shown-mid-poll', 60_000, () => new Promise((resolve) => replies.push(resolve)));
  store.subscribe(() => {});
  globalThis.document.hidden = true;
  await store.refresh();
  globalThis.document.hidden = false;
  onShow();
  replies[0]('old');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(replies.length, 2);
});
