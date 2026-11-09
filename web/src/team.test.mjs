import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { toLocalEvent, toLocalSession, toTeamCreate, toEngines, agentModes, teamFetch } from './team.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { toLocalEvent, toLocalSession, toTeamCreate, toEngines, agentModes, teamFetch } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('team events become the local events the chat view reads, and unknown kinds keep their seq', () => {
  assert.deepEqual(toLocalEvent({ seq: 1, ts: 't', kind: 'user', text: 'hi' }), { seq: 1, ts: 't', type: 'user', text: 'hi' });
  assert.deepEqual(toLocalEvent({ seq: 2, ts: 't', kind: 'tool', name: 'Bash', input: { command: 'ls' } }), { seq: 2, ts: 't', type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'ls' } });
  assert.equal(toLocalEvent({ seq: 3, kind: 'status', status: 'running' }).busy, true);
  assert.equal(toLocalEvent({ seq: 4, kind: 'result', text: 'x', isError: true }).isError, true);
  assert.equal(toLocalEvent({ seq: 5, kind: 'result', text: 'done' }).isError, false);
  assert.deepEqual(toLocalEvent({ seq: 6, ts: 't', kind: 'exit', code: 0 }), { seq: 6, ts: 't', type: 'team_exit' });
});

test('a team session row maps repo to cwd and a running pod to idle', () => {
  assert.deepEqual(toLocalSession({ id: 's1', repo: 'https://x/r', title: 'T', model: 'm', status: 'running', createdAt: 'c', endedAt: null }),
    { id: 's1', cwd: 'https://x/r', title: 'T', model: 'm', status: 'idle', created: 'c', updated: 'c' });
});

test('a new chat sends the agent of the chosen model and any repo text for the server to check', () => {
  assert.deepEqual(toTeamCreate({ cwd: ' https://x/r ', model: 'gpt-6.1-sol', prompt: 'p', mode: 'plan' }), { agent: 'codex', prompt: 'p', model: 'gpt-6.1-sol', repo: 'https://x/r' });
  assert.deepEqual(toTeamCreate({ cwd: '', prompt: 'p' }), { agent: 'claude', prompt: 'p' });
});

test('only enabled agents become engines, and each agent keeps its permission mode', () => {
  const r = toEngines([{ name: 'claude', enabled: true, permissionMode: 'acceptEdits' }, { name: 'codex', enabled: false }], 'h');
  assert.deepEqual(Object.keys(r.hosts.h.engines), ['claude']);
  assert.equal(agentModes.claude, 'acceptEdits');
});

test('local calls are routed onto team routes and local-only calls never reach the server', async () => {
  globalThis.location = { href: 'http://team.test/', pathname: '/', search: '', assign() {} };
  const calls = [];
  const native = async (url, init) => { calls.push(`${init?.method ?? 'GET'} ${url}${init?.body ? ` ${init.body}` : ''}`); return new Response('{}', { status: 200 }); };
  const f = teamFetch(native);
  assert.deepEqual(await (await f('api/canopies')).json(), { canopies: [] });
  await f('api/sessions/s1/send', { method: 'POST', body: JSON.stringify({ text: 'go' }) });
  await f('api/sessions/s1/stop', { method: 'POST' });
  assert.equal((await f('api/board')).status, 404);
  assert.deepEqual(calls, ['POST api/sessions/s1/prompt {"text":"go"}', 'DELETE api/sessions/s1 {}']);
});

test('team mode confirms before ending a chat and blocks the chat menu keys', async () => {
  const { readFileSync } = await import('node:fs');
  const comp = readFileSync(new URL('./Composer.tsx', import.meta.url), 'utf8');
  assert.match(comp, /TEAM\) setAskEnd\(true\); else void actions\.current\.handle\.stop\(\)/);
  assert.match(comp, /TEAM \? setAskEnd\(true\) : void handle\.stop\(\)/);
  const side = readFileSync(new URL('./Sidebar.tsx', import.meta.url), 'utf8');
  assert.match(side, /if \(!TEAM && \(e\.key === 'ContextMenu'/);
  const menus = readFileSync(new URL('./sidebarMenus.tsx', import.meta.url), 'utf8');
  assert.match(menus, /onKeyDownCapture=.*ArrowDown.*aria-haspopup=menu.*stopPropagation\(\); menuKeys\(ref, close\)\(e\)/);
});
