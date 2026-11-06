import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The bundler reads sources as UTF-8; a stray Windows-1252 byte ships as a replacement character.
test('board and dashboard sources are valid UTF-8', () => {
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  for (const dir of ['.', '../dashboard']) {
    const at = new URL(`${dir}/`, import.meta.url);
    for (const f of readdirSync(fileURLToPath(at)).filter((n) => /\.(tsx?|mjs|css)$/.test(n))) {
      assert.doesNotThrow(() => utf8.decode(readFileSync(new URL(f, at))), `${dir}/${f}`);
    }
  }
});
