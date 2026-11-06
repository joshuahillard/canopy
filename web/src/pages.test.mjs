import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: {
    contents: "export { buildItems, optionIndex } from './Palette.tsx'; export { pullFor } from './PrStrip.tsx'; export { folderCrumbs } from './FolderBrowser.tsx'; export { earlierMissing } from './Chat.tsx'; export { mergeSettings } from './Settings.tsx';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
  },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { buildItems, optionIndex, pullFor, folderCrumbs, earlierMissing, mergeSettings } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const BS = String.fromCharCode(92);

test('the command palette shows and finds a chat by its renamed title', () => {
  const sessions = { 'MAIN-PC:s1': { key: 'MAIN-PC:s1', host: 'MAIN-PC', cwd: 'C:/code/app', last_seen: '2026-11-06T00:00:00Z', ask: 'fix the login bug', subagents: {} } };
  const [item] = buildItems(sessions, { 'MAIN-PC:s1': 'Release checklist' });
  assert.equal(item.title, 'Release checklist');
  assert.ok(item.hay.includes('release checklist'));
  assert.ok(item.hay.includes('login bug'));
});

test('the palette highlight never lands on a status row', () => {
  const rows = [{ cmd: { id: 's', label: 'Default model: Opus', status: true } }, { cmd: { id: 'a', label: 'Set default model to Sonnet' } }];
  assert.equal(optionIndex(rows, 0), 1);
  assert.equal(optionIndex([{ cmd: { id: 'a', label: 'x' } }, { cmd: { id: 's', label: 'y', status: true } }], 5), 0);
  assert.equal(optionIndex([], 0), 0);
});

test('a failed message search says so and offers Retry instead of Nothing matches', () => {
  const palette = src('./Palette.tsx');
  assert.match(palette, /failed: true/);
  assert.match(palette, /searchFailed \? 'Message search failed\.'/);
  assert.match(palette, />Retry<\/Button>/);
});

test('a chat shows the pull request of its own repository when two repos share a branch name', () => {
  const pr = (repo, number) => ({ repo, number, title: 't', url: `https://github.com/${repo}/pull/${number}`, branch: 'fix/x', checks: { passed: 0, total: 0 }, additions: 0, deletions: 0 });
  const pulls = [pr('josh/alpha', 1), pr('josh/canopy', 2)];
  assert.equal(pullFor(pulls, 'josh', 'fix/x', `C:${BS}Users${BS}j${BS}Developer${BS}worktrees${BS}canopy${BS}fix-x`).number, 2);
  assert.equal(pullFor(pulls, 'josh', 'fix/x', '/Users/j/Developer/josh/alpha/web').number, 1);
  assert.equal(pullFor(pulls, 'josh', 'fix/x', '/Users/j/Developer/josh/other'), null);
  assert.equal(pullFor(pulls, 'josh', 'fix/x', '/code/alpha/canopy').number, 2, 'the nearest folder names the repo');
  assert.equal(pullFor(pulls, 'josh', 'fix/x', `D:${BS}alpha${BS}canopy${BS}web`).number, 2);
});

test('folder breadcrumbs keep the network share root and the drive root', () => {
  const unc = `${BS}${BS}NAS${BS}share${BS}project`;
  assert.deepEqual(folderCrumbs(unc, BS), [
    { label: `${BS}${BS}NAS${BS}share`, path: `${BS}${BS}NAS${BS}share${BS}` },
    { label: 'project', path: unc },
  ]);
  assert.deepEqual(folderCrumbs(`C:${BS}Users${BS}j`, BS).map((c) => c.path), [`C:${BS}`, `C:${BS}Users`, `C:${BS}Users${BS}j`]);
  assert.deepEqual(folderCrumbs('/home/j', '/').map((c) => c.path), ['/home', '/home/j']);
});

test('Choose waits for the listing of the folder you went to', () => {
  assert.match(src('./FolderBrowser.tsx'), /disabled=\{!dir \|\| loading\}/);
});

test('Earlier history not saved shows only when Canopy never saw the chat start', () => {
  assert.equal(earlierMissing([{ event: 'SessionStart', source: 'startup' }, { event: 'UserPromptSubmit' }]), false);
  assert.equal(earlierMissing([{ event: 'UserPromptSubmit' }, { event: 'Stop' }]), true);
  assert.equal(earlierMissing([{ event: 'SessionStart', source: 'compact' }, { event: 'Stop' }]), true);
  assert.equal(earlierMissing([]), false);
  assert.match(src('./Chat.tsx'), /!liveId && earlierMissing\(history\.events\)/);
});

test('Find loads earlier history once per open, not again after each failure', () => {
  const chat = src('./Chat.tsx');
  assert.match(chat, /findOpen && liveId && handle\.hasEarlier && <LoadAll/);
  assert.match(chat, /useEffect\(\(\) => \{ void once\.current\(\); \}, \[\]\)/);
});

test('Escape in the Follow view details closes the details, not the running chat', () => {
  assert.match(src('./Flow.tsx'), /<section data-escape-owner aria-label=\{`Details for/);
});

test('Escape in the folder browser does not also close the New chat page', () => {
  assert.match(src('./NewSession.tsx'), /e\.key === 'Escape' && !busy && e\.currentTarget\.contains\(e\.target as Node\)/);
});

test('Windows paths show their last folder names in the Files panel and the Follow view', () => {
  assert.match(src('./Explorer.tsx'), /const name = basename\(cwd\);/);
  assert.ok(src('./Flow.tsx').includes(`f.split(/[${BS}${BS}/]/).slice(-2).join('/')`));
});

test('both message boxes ignore the Enter that confirms IME input on macOS', () => {
  assert.match(src('./Composer.tsx'), /if \(composing\(e\.nativeEvent\)/);
  assert.match(src('./NewSession.tsx'), /if \(composing\(e\.nativeEvent\)/);
});

test('settings saves merge into the stored value and follow other tabs', () => {
  assert.match(src('./Settings.tsx'), /window\.addEventListener\('storage', sync\)/);
});

test('a stale settings view changes only what it changed, at every depth', () => {
  const seen = { theme: 'dark', sessions: { model: 'opus', permissionMode: 'acceptEdits', cwd: 'C:/a' }, bindings: { 'app.palette': 'Mod+K', 'app.new': 'Mod+N' }, providers: { projects: { 'C:/a': { model: { claude: 'haiku' } } } } };
  const stored = { ...seen, sessions: { ...seen.sessions, permissionMode: 'plan' }, bindings: { ...seen.bindings, 'app.find': 'Mod+F' }, providers: { projects: { ...seen.providers.projects, 'C:/b': { hidden: ['grok'] } } } };
  const next = mergeSettings(stored, seen, {
    sessions: { ...seen.sessions, model: 'sonnet' },
    bindings: { 'app.palette': 'Ctrl+K' },
    providers: { projects: { 'C:/a': { model: { claude: 'opus' } } } },
  });
  assert.deepEqual(next.sessions, { model: 'sonnet', permissionMode: 'plan', cwd: 'C:/a' });
  assert.deepEqual(next.bindings, { 'app.palette': 'Ctrl+K', 'app.find': 'Mod+F' }, 'a removed binding stays removed, another tab binding stays');
  assert.deepEqual(next.providers.projects, { 'C:/a': { model: { claude: 'opus' } }, 'C:/b': { hidden: ['grok'] } });
  assert.equal(next.theme, 'dark');
});

test('connections links open Providers; Health sends GitHub and Linear fixes to inbox directly (server/healthChecks.test.mjs)', () => {
  assert.match(src('./Settings.tsx'), /connections: 'providers'/);
});
