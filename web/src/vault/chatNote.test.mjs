import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chatNote, defaultNotePath } from './chatNote.ts';

const tok = { input: 1000, output: 200, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 };
const session = {
  key: 'MAIN-PC:abc', host: 'MAIN-PC', session_id: 'abc', cwd: 'C:/repo', model: 'claude-opus-5-5',
  tokens: tok, started: '2026-11-01T10:00:00', ask: 'latest ask', last_message: 'All done.', tool_count: 7,
  trail: [{ ts: '', kind: 'ask', text: 'First ask', iteration: 1 }, { ts: '', kind: 'ask', text: 'Second', iteration: 2 }],
  subagents: { a1: { agent_type: 'general-purpose', model: 'haiku', status: 'done', reason: 'Lookup worker', description: 'find x' } },
};

test('chatNote has frontmatter, back link, ask, reply, agents and totals', () => {
  const n = chatNote(session, 'MAIN-PC:abc', 'Fix "board"', 'http://localhost:8790/');
  assert.match(n, /^---\ntitle: "Fix \\"board\\""\naliases: \["Fix \\"board\\""\]\ncanopy-chat: "MAIN-PC:abc"\nsession-id: "abc"\nhost: "MAIN-PC"\nmodel: "claude-opus-5-5"\ncwd: "C:\/repo"\ndate: 2026-11-01\n---\n/);
  assert.ok(n.includes('[Open in Canopy](http://localhost:8790/?chat=MAIN-PC%3Aabc)'));
  assert.ok(n.includes('## Ask\n\nFirst ask'));
  assert.ok(n.includes('## Last reply\n\nAll done.'));
  assert.ok(n.includes('- Lookup worker (general-purpose, haiku, done)'));
  assert.ok(n.includes('Tokens: 1,200. Tools: 7.'));
});

test('chatNote without a session still links back', () => {
  const n = chatNote(null, 'k', 'T', 'http://x');
  assert.ok(n.includes('[Open in Canopy](http://x/?chat=k)'));
  assert.ok(!n.includes('## Agents'));
});

test('defaultNotePath strips unsafe characters', () => {
  assert.equal(defaultNotePath('Canopy/Chats/', 'a/b: c?', '2026-11-01T12:00:00'), 'Canopy/Chats/2026-11-01 ab c.md');
});

test('a chat with no hook session saves its ask and last reply from the messages it shows', () => {
  const n = chatNote(null, 'live:x', 'T', 'http://x', [{ mine: true, text: 'Port the parser' }, { mine: false, text: 'Working' }, { mine: false, text: 'Parser ported.' }]);
  assert.ok(n.includes('## Ask\n\nPort the parser'));
  assert.ok(n.includes('## Last reply\n\nParser ported.'));
});

test('note dates use the local calendar day, not the UTC one', () => {
  const tz = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    assert.equal(defaultNotePath('N', 'T', '2026-11-02T03:00:00Z'), 'N/2026-11-01 T.md');
    assert.match(chatNote({ ...session, started: '2026-11-02T03:00:00Z' }, 'k', 'T', 'http://x'), /\ndate: 2026-11-01\n/);
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
});

test('Enter in the path box does not save again while saving or after a save', () => {
  const src = readFileSync(new URL('./ChatVaultButtons.tsx', import.meta.url), 'utf8');
  assert.match(src, /if \(e\.key === 'Enter' && state\.kind !== 'busy' && state\.kind !== 'saved'\) void save\(\);/);
});
