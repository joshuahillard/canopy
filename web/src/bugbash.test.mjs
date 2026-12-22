import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Source-level guards for the Dec 22 bug bash: the hooks and components need a browser, so these pin the fixed lines.
const src = (f) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), f), 'utf8');

test('managed-chat fallback matches host as well as session id', () => {
  assert.match(src('Chat.tsx'), /s\.session_id === info\.claudeSessionId && s\.host === info\.host/);
});
test('history error renders without waiting for loading', () => {
  assert.match(src('Chat.tsx'), /\{history\.error && !liveId && <p role="status"/);
  assert.match(src('useSession.ts'), /loading: false, error: errMsg\(error\)/);
});
test('Latest jump stays pinned until the bottom is reached', () => {
  const s = src('Chat.tsx');
  assert.match(s, /jumping\.current = true/);
  assert.match(s, /pinned\.current = near \|\| jumping\.current/);
});
test('new chat prompt persists as a draft and clears after create', () => {
  const s = src('NewSession.tsx');
  assert.match(s, /loadDraft\(DRAFT_KEY\)/);
  assert.match(s, /saveDraft\(DRAFT_KEY, ''\)/);
});
test('folder model override is not remembered and the account follows the engine', () => {
  const s = src('NewSession.tsx');
  assert.match(s, /save\(REMEMBERED\.model, chosen\.current\)/);
  assert.match(s, /setAccount\(accountFor\(model\)\); \}, \[engine\]/);
});
test('live frames skip sequences already received', () => {
  assert.match(src('useSession.ts'), /replay \|\| s === undefined \|\| !received\.has\(s\)/);
});
test('Escape and arrows ignore IME composition', () => {
  assert.match(src('ui/GlassOverlay.tsx'), /if \(!composing\(e\)\) close\.current\(\)/);
  assert.match(src('Palette.tsx'), /const onKey = [^\n]*\n\s*if \(composing\(ev\.nativeEvent\)\) return;/);
});
test('run history loading does not depend on the canopy filter', () => {
  assert.match(src('automations/RunHistory.tsx'), /setRuns\(null\); setError\(''\); \}, \[automationId, failedOnly\]\)/);
});
test('scrubbed state memo depends on evVer', () => {
  assert.match(src('useLive.ts'), /\[scrubT, liveState, loaded, evVer\]/);
});
test('sidebar nav text meets the primary text floor', () => {
  const css = src('sidebar.css');
  assert.match(css, /\.aw-nav-kbd \{[^}]*color: var\(--text-primary\)/);
  assert.match(css, /\.aw-nav-badge \{[^}]*color: var\(--text-primary\)/);
  assert.match(css, /\.aw-nav-btn \.aw-nav-label \{ color: var\(--text-primary\)/);
  assert.match(css, /\.aw-nav-scroll \{ padding-bottom/);
});
