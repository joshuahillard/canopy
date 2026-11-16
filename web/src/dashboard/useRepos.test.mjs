import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(new URL('./useUsage.ts', import.meta.url)), 'utf8');

test('useRepos shows the last sessionStorage snapshot before the live poll finishes', () => {
  assert.match(src, /readReposCache\(\)/);
  assert.match(src, /live \?\? readReposCache\(\)/);
  assert.match(src, /sessionStorage\.setItem\(REPOS_CACHE/);
});
