import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkScaffold, SAVE_LOCATION_ERROR } from './api.ts';

const src = readFileSync(new URL('./Setup.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('another machine gets an IP address, which the server needs to accept its hooks', () => {
  assert.match(src, /<Field label="IP address">\{\(id\) => <input id=\{id\} className="st-input" value=\{m\.ip \?\? ''\}/);
  assert.match(src, /local: false, ip: m\.ip\?\.trim\(\) \|\| undefined,/);
});

test('an unexpected scaffold body is a friendly error, not a TypeError', () => {
  for (const bad of [{}, null, { wrote: [] }, { wrote: 'x', vault: { path: '/a' } }]) assert.throws(() => checkScaffold(bad), { message: SAVE_LOCATION_ERROR });
  const ok = { wrote: ['a'], vault: { path: '/a', boardsFolder: 'b', notesFolder: 'n', defaultBoard: 'd' } };
  assert.equal(checkScaffold(ok), ok);
});
