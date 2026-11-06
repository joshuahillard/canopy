import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./Setup.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('another machine gets an IP address, which the server needs to accept its hooks', () => {
  assert.match(src, /<Field label="IP address">\{\(id\) => <input id=\{id\} className="st-input" value=\{m\.ip \?\? ''\}/);
  assert.match(src, /local: false, ip: m\.ip\?\.trim\(\) \|\| undefined,/);
});
