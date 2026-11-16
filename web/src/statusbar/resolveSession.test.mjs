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

test('status model falls back from the live session to the hook session to nothing', () => {
  const hook = { session_id: 's-9', host: 'MAIN-PC', model: 'claude-sonnet' };
  const withModel = [{ id: 'a1', host: 'MAIN-PC', claudeSessionId: 's-9', model: 'claude-opus-5-5' }];
  const noModel = [{ id: 'a1', host: 'MAIN-PC', claudeSessionId: 's-9', model: null }];
  assert.equal(resolveStatusModel(withModel, 'live:a1', hook), 'claude-opus-5-5');
  assert.equal(resolveStatusModel(withModel, 'MAIN-PC:s-9', hook), 'claude-opus-5-5');
  assert.equal(resolveStatusModel(noModel, 'live:a1', hook), 'claude-sonnet');
  assert.equal(resolveStatusModel(noModel, 'live:a1', null), null);
});
