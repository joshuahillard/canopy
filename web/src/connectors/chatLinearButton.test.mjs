import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the picked issue follows the chat: it resets when the session changes', () => {
  const s = readFileSync(new URL('./ChatLinearButton.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(s, /useEffect\(\(\) => \{\n\s*setPicked\(picks\.get\(sessionKey\) \?\? null\);\n\s*if \(!connected \|\| linked \|\| picks\.has\(sessionKey\)\) return;/);
});
