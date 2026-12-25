import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resumeCommand, routeRequest, termLink, urlRanges } from './requests.ts';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('hiding the panel keeps its shells mounted; only closing a tab ends one', () => {
  const host = src('./TerminalHost.tsx');
  assert.doesNotMatch(host, /\{p\.open && \(\n\s+<section className="term-panel"/);
  assert.match(host, /\{\(p\.open \|\| tabs\.length > 0\) && \(\n\s+<section className="term-panel"[^>]*hidden=\{!p\.open\}/);
  assert.match(src('./terminal.css'), /\.term-panel\[hidden\] \{ display: none; \}/);
});

test('each tab keeps the folder it opened in, so switching chats does not restart its shell', () => {
  const host = src('./TerminalHost.tsx');
  assert.match(host, /const add = useCallback\(\(t: Omit<Tab, "id"> = \{ cwd: p\.cwd \}\)/);
  assert.match(host, /<XtermView key=\{id\} id=\{id\} active=\{p\.open && id === active\} cwd=\{cwd\}/);
  assert.doesNotMatch(host, /cwd=\{p\.cwd\}/);
});

test('tabs do not claim a shell the server may not have started', () => {
  const host = src('./TerminalHost.tsx');
  assert.doesNotMatch(host, /PowerShell/);
  assert.match(host, />Terminal \{i \+ 1\}</);
});

const tabs = [{ id: 'a', cwd: '/work/a' }, { id: 'b', cwd: '/work/b' }];

test('an open-terminal request focuses the tab in that folder, or adds one', () => {
  assert.deepEqual(routeRequest(tabs, 'a', { cwd: '/work/b' }), { focus: 'b' });
  assert.deepEqual(routeRequest(tabs, 'a', { cwd: '/work/c' }), { add: { cwd: '/work/c', command: undefined, run: true } });
  assert.deepEqual(routeRequest(tabs, 'b', {}, '/work/a'), { focus: 'b' });
  assert.deepEqual(routeRequest([], '', {}, '/work/a'), { add: { cwd: '/work/a', command: undefined, run: true } });
});

test('a request with a command always gets a fresh shell in its folder and runs it', () => {
  assert.deepEqual(routeRequest(tabs, 'a', { cwd: '/work/a', command: 'npm test' }), { add: { cwd: '/work/a', command: 'npm test', run: true } });
  assert.deepEqual(routeRequest(tabs, 'a', { command: 'ls', run: false }, '/work/b'), { add: { cwd: '/work/b', command: 'ls', run: false } });
});

test('terminal links from a chat open the panel and only type their command', () => {
  assert.deepEqual(termLink('terminal:?cwd=%2Fwork%2Fa&cmd=npm%20test'), { cwd: '/work/a', command: 'npm test', run: false });
  assert.deepEqual(termLink('terminal://?cmd=ls'), { cwd: undefined, command: 'ls', run: false });
  assert.deepEqual(termLink('terminal:?cmd=printf%20x%0D%0A'), { cwd: undefined, command: 'printf x', run: false });
  assert.deepEqual(termLink('terminal:'), { cwd: undefined, command: undefined, run: false });
  assert.deepEqual(termLink('vscode://command/workbench.action.terminal.new'), {});
  assert.equal(termLink('https://example.com/terminal:?cmd=ls'), null);
  assert.equal(termLink('vscode://command/workbench.action.terminal.kill'), null);
});

test('web addresses in terminal text are found without trailing punctuation', () => {
  assert.deepEqual(urlRanges('see https://a.dev/x?y=1, then (http://localhost:8792/).'), [
    { start: 4, end: 23, url: 'https://a.dev/x?y=1' },
    { start: 31, end: 53, url: 'http://localhost:8792/' },
  ]);
  assert.deepEqual(urlRanges('no links here'), []);
});

test('a closed tab ends its shell; hiding or reloading only detaches', () => {
  assert.match(src('./TerminalHost.tsx'), /const close = \(id: string\) => \{\n\s+killTerminal\(id\);/);
  assert.match(src('./sockets.ts'), /JSON\.stringify\(\{ t: "k" \}\)/);
  assert.doesNotMatch(src('./XtermView.tsx'), /t: "k"/);
});

test('every way to ask for a terminal goes to the built-in panel', () => {
  assert.match(src('../projects/ProjectRow.tsx'), /Open in terminal/);
  assert.match(src('../projects/ProjectRow.tsx'), /openTerminal\(\{ cwd: cwd \?\? undefined \}\)/);
  assert.match(src('../markdown.tsx'), /const term = termLink\(token\.href\);\n\s+if \(term\) return <a [^\n]*openTerminal\(term\)/);
  assert.match(src('../main.tsx'), /'app\.terminal': \(\) => \{ if \(!TEAM\) setTermOpen/);
  assert.match(src('../main.tsx'), /<TerminalHost open=\{termOpen\} onOpen=\{\(\) => setTermOpen\(true\)\}/);
  assert.match(src('../shortcuts.ts'), /id: 'app\.terminal', label: 'Toggle terminal'/);
});

test('a terminal chat resumes in Canopy\'s terminal with its own engine', () => {
  assert.equal(resumeCommand({ id: 'abc', model: 'claude-opus-5-6' }), 'claude --resume abc');
  assert.equal(resumeCommand({ id: 'abc', model: null }), 'claude --resume abc');
  assert.equal(resumeCommand({ id: 'r1', model: 'gpt-6.1-sol' }), 'codex resume r1');
  assert.equal(resumeCommand({ id: 'g1', model: 'gemini-4-neon-high' }), 'agy --conversation g1');
  assert.match(src('../Composer.tsx'), /openTerminal\(\{ cwd, command: resumeCommand\(resume\) \}\)/);
});
