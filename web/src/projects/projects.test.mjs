import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from './projects.ts';

test('a failed project load is asked again instead of leaving the list empty', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const realFetch = globalThis.fetch;
  const replies = [() => Promise.reject(new Error('offline')), () => Promise.resolve(new Response(JSON.stringify({ local: 'PC', imported: null, editor: null, projects: [] })))];
  let calls = 0;
  globalThis.fetch = () => { calls++; return replies.shift()(); };
  try {
    await load();
    assert.equal(calls, 1);
    t.mock.timers.tick(5_000);
    assert.equal(calls, 2);
  } finally { globalThis.fetch = realFetch; }
});

test('a machine with no folder is sent as null, which the server reads as unset', () => {
  const row = readFileSync(new URL('./ProjectRow.tsx', import.meta.url), 'utf8');
  assert.match(row, /\(h === host \? val : folders\[h\]\?\.trim\(\) \?\? folderFor\(h\)\)\.trim\(\) \|\| null\]\)\) \};/);
});

test('project menu outside click ignores only its own more button', () => {
  const row = readFileSync(new URL('./ProjectRow.tsx', import.meta.url), 'utf8');
  const menu = row.slice(row.indexOf('function ProjectMenu'), row.indexOf('const commitName'));
  assert.match(menu, /ownMore = anchor\(\)\?\.querySelector\('\.aw-proj-more'\)/);
  assert.doesNotMatch(menu, /closest\?\.\('\.nk-scrim, \.aw-proj-more'\)/);
});

test('outside click ignores the open trigger so its own click can close the dialog', () => {
  const row = readFileSync(new URL('./ProjectRow.tsx', import.meta.url), 'utf8');
  const form = readFileSync(new URL('./NewProject.tsx', import.meta.url), 'utf8');
  assert.match(row, /OPEN_TRIGGER = '\[aria-haspopup="dialog"\]\[aria-expanded="true"\]'/);
  assert.match(row.slice(row.indexOf('function ProjectMenu'), row.indexOf('const commitName')), /closest\?\.\(OPEN_TRIGGER\)/);
  assert.match(form, /closest\?\.\(OPEN_TRIGGER\)/);
});

test('the project page lists own chats newest first', () => {
  const src = readFileSync(new URL('./pageData.ts', import.meta.url), 'utf8');
  assert.match(src, /\.sort\(\(a, b\) => b\.last - a\.last\)/);
});

test('the new project form never shares the class sidebar.css hides for the row "+" button', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.doesNotMatch(read('./NewProject.tsx'), /aw-proj-new/);
  assert.match(read('../sidebar.css'), /\.aw-nav \.aw-proj-new \{[^}]*opacity: 0/);
});

test('Projects is one flat nav item that opens a searchable sheet, with no fold rows', () => {
  const side = readFileSync(new URL('../Sidebar.tsx', import.meta.url), 'utf8');
  const sheet = readFileSync(new URL('../ProjectSheet.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(side, /FoldRow|useFold|data-nav-fold|aw-nav-nest/);
  assert.match(side, /id="projects"[^\n]*dialog expanded=\{sheetOpen\}/);
  assert.match(sheet, /aria-label="Search projects"/);
  assert.match(sheet, /e\.key === 'Escape'[^\n]*onClose\(true\)/);
});
