import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('./resolveSession.ts', import.meta.url))],
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { resolveStatusSession, resolveStatusModel } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const lives = [{ id: 'a1', host: 'MAIN-PC', claudeSessionId: 's-9' }];
const sessions = {
  'MAIN-PC:s-9': { key: 'MAIN-PC:s-9', host: 'MAIN-PC', session_id: 's-9', model: 'claude-sonnet' },
};

test('a live tab resolves to the hook session the sidebar uses', () => {
  const state = { sessions };
  assert.equal(resolveStatusSession(state, lives, null, 'live:a1')?.key, 'MAIN-PC:s-9');
  assert.equal(resolveStatusSession(state, lives, null, 'live:b2'), null);
});

test('a passed hook session still resolves when the tab is an alias', () => {
  const state = { sessions };
  const hook = sessions['MAIN-PC:s-9'];
  assert.equal(resolveStatusSession(state, lives, hook, 'live:a1')?.key, 'MAIN-PC:s-9');
});

test('status model prefers the model that answered, then the hook model, then the requested one', () => {
  const hook = { session_id: 's-9', host: 'MAIN-PC', model: 'claude-sonnet' };
  const ran = [{ id: 'a1', host: 'MAIN-PC', claudeSessionId: 's-9', model: 'opus', ranModel: 'claude-opus-5-6' }];
  const asked = [{ id: 'a1', host: 'MAIN-PC', claudeSessionId: 's-9', model: 'opus' }];
  assert.equal(resolveStatusModel(ran, 'live:a1', hook), 'claude-opus-5-6');
  assert.equal(resolveStatusModel(ran, 'MAIN-PC:s-9', hook), 'claude-opus-5-6');
  assert.equal(resolveStatusModel(asked, 'live:a1', hook), 'claude-sonnet');
  assert.equal(resolveStatusModel(asked, 'live:a1', null), 'opus');
  assert.equal(resolveStatusModel([{ ...asked[0], model: null }], 'live:a1', null), null);
});
