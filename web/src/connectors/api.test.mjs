import { test } from 'node:test';
import assert from 'node:assert/strict';
import { githubPrAction } from './api.ts';

test('githubPrAction sends confirm:true, since the server refuses write actions without it', async () => {
  let sent;
  globalThis.fetch = async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return new Response('{"ok":true}', { status: 200 }); };
  await githubPrAction({ provider: 'github', kind: 'pr', repo: 'o/r', number: 7 }, 'merge');
  assert.equal(sent.url, '/api/connectors/github/actions/prAction');
  assert.deepEqual(sent.body, { repo: 'o/r', number: 7, action: 'merge', confirm: true });
});
