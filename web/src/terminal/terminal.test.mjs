import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('hiding the panel keeps its shells mounted; only closing a tab ends one', () => {
  const host = src('./TerminalHost.tsx');
  assert.doesNotMatch(host, /\{p\.open && \(\n\s+<section className="term-panel"/);
  assert.match(host, /\{\(p\.open \|\| tabs\.length > 0\) && \(\n\s+<section className="term-panel"[^>]*hidden=\{!p\.open\}/);
  assert.match(src('./terminal.css'), /\.term-panel\[hidden\] \{ display: none; \}/);
});

test('each tab keeps the folder it opened in, so switching chats does not restart its shell', () => {
  const host = src('./TerminalHost.tsx');
  assert.match(host, /setTabs\(\(t\) => \[\.\.\.t, \{ id, cwd: p\.cwd \}\]\)/);
  assert.match(host, /<XtermView key=\{id\} active=\{p\.open && id === active\} cwd=\{cwd\} \/>/);
  assert.doesNotMatch(host, /cwd=\{p\.cwd\}/);
});

test('tabs do not claim a shell the server may not have started', () => {
  const host = src('./TerminalHost.tsx');
  assert.doesNotMatch(host, /PowerShell/);
  assert.match(host, />Terminal \{i \+ 1\}</);
});
