import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export * from './actions.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'browser',
});
const { actionsFor, quickAction, postAction, startFixChat } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const c = (kind, status, over = {}) => ({ id: `${kind}:x`, kind, name: 'thing', source: kind === 'job' ? 'launchd' : kind, status, red: status === 'failed', detail: '', lastRunAt: null, cadence: null, link: null, runs: [], ...over });
const keys = (card) => actionsFor(card).map((a) => a.key);

test('job actions', () => {
  assert.deepEqual(keys(c('job', 'ok')), ['run', 'pause', 'log', 'reveal', 'fix']);
  assert.deepEqual(keys(c('job', 'failed')), ['run', 'pause', 'log', 'reveal', 'fix', 'snooze']);
  // Copy command only when the card carries a command, so it never copies an empty string.
  assert.deepEqual(keys(c('job', 'ok', { fix: 'launchctl list x' })), ['run', 'pause', 'log', 'reveal', 'copy', 'fix']);
  assert.deepEqual(keys(c('job', 'ok', { paused: true })).slice(0, 2), ['run', 'resume']);
  const snoozed = c('job', 'failed', { snoozedUntil: Date.now() + 60_000 });
  assert.equal(keys(snoozed).at(-1), 'unsnooze');
  const byKey = Object.fromEntries(actionsFor(c('job', 'late')).map((a) => [a.key, a]));
  assert.deepEqual([byKey.run.confirm, byKey.pause.confirm, byKey.snooze.confirm], ['inline', 'dialog', 'inline']);
  assert.equal(byKey.log.mutating, false);
});

test('Task Scheduler jobs get only Fix and Snooze, and no Run now quick action', () => {
  const task = (status, over) => c('job', status, { id: 'task:Home Sync', source: 'Task Scheduler', ...over });
  assert.deepEqual(keys(task('ok')), ['fix']);
  assert.deepEqual(keys(task('failed')), ['fix', 'snooze']);
  assert.deepEqual(keys(task('failed', { snoozedUntil: Date.now() + 60_000 })), ['fix', 'unsnooze']);
  assert.equal(quickAction(task('ok')), null);
});

test('other kinds', () => {
  assert.deepEqual(keys(c('dashboard', 'ok')), ['vercel', 'fix']);
  assert.deepEqual(keys(c('lake', 'ok')), ['refresh', 'fix']);
  assert.equal(actionsFor(c('lake', 'ok'))[0].confirm, 'dialog');
  assert.deepEqual(keys(c('cloud', 'ok')), ['fix']);
  assert.deepEqual(keys(c('dataset', 'ok')), ['fix']);
});

test('quickAction', () => {
  assert.equal(quickAction(c('job', 'failed')).key, 'fix');
  assert.equal(quickAction(c('job', 'ok')).key, 'run');
  assert.equal(quickAction(c('lake', 'ok')), null);
  assert.equal(quickAction(c('lake', 'failed')).key, 'fix');
});

test('postAction posts a relative url and survives failures', async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push([url, JSON.parse(init.body), init.method]); return { status: 200, json: async () => ({ ok: true, action: 'snooze', snoozedUntil: 5 }) }; };
  assert.deepEqual(await postAction('job:a', 'snooze', 4), { ok: true, action: 'snooze', snoozedUntil: 5 });
  assert.deepEqual(calls[0], ['api/infra/action', { id: 'job:a', action: 'snooze', hours: 4 }, 'POST']);
  globalThis.fetch = async () => ({ status: 500, json: async () => { throw new Error('bad'); } });
  assert.deepEqual(await postAction('job:a', 'run'), { ok: false, action: 'run', error: 'HTTP 500' });
  globalThis.fetch = async () => { throw new Error('offline'); };
  assert.deepEqual(await postAction('job:a', 'run'), { ok: false, action: 'run', error: 'offline' });
});

test('startFixChat dispatches canopy:new-chat with a prompt', () => {
  let got = null;
  globalThis.window = { dispatchEvent: (e) => { got = e; } };
  globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init.detail; } };
  startFixChat(c('job', 'failed'), null);
  assert.equal(got.type, 'canopy:new-chat');
  assert.match(got.detail.prompt, /propose a fix/);
  assert.equal('cwd' in got.detail, false);
});
