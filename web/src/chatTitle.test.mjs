import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('./chatTitle.ts', import.meta.url))],
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { openChatTitle } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('openChatTitle matches chatLabel from the first ask when the row is a live tab', () => {
  const lives = [{ id: 'a1', host: 'MAIN-PC', claudeSessionId: 's-9', cwd: 'C:/x', updated: '', created: '' }];
  const state = { sessions: { 'MAIN-PC:s-9': { key: 'MAIN-PC:s-9', host: 'MAIN-PC', session_id: 's-9', ask: '> [plan](x)', trail: [], last_seen: '', started: '', project: 'x' } } };
  assert.equal(openChatTitle('live:a1', state, lives, {}), 'plan');
});
