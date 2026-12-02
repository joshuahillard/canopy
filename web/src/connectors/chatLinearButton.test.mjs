import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the picked issue follows the chat: it resets when the session changes', () => {
  const s = readFileSync(new URL('./ChatLinearButton.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(s, /useEffect\(\(\) => \{\n\s*setPicked\(picks\.get\(sessionKey\) \?\? null\);\n\s*if \(!connected \|\| linked \|\| picks\.has\(sessionKey\)\) return;/);
});

test('the preview drafts from the whole chat and Post waits for the draft', () => {
  const s = readFileSync(new URL('./ChatLinearButton.tsx', import.meta.url), 'utf8');
  assert.match(s, /runAction<[^>]+>\('linear', 'draft', \{ issueId: target\.id, messages \}\)/);
  assert.match(s, /disabled=\{drafting \|\| !body\.trim\(\)/);
});
