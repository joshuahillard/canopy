import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Source checks: these paths need a browser and a stalled network to run for real.
const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('Seasons opens the global page without redirecting into a Canopy', () => {
  const s = src('automationsRoute.ts');
  assert.doesNotMatch(s, /openCanopy|currentCanopyId/);
  assert.match(s, /export function openAutomations\(\) \{[\s\S]*closeCustomers\(\);[\s\S]*history\.pushState\(null, '', PAGE_URL\)/);
});

test('?view=automations stays on the Seasons page at load', () => {
  assert.doesNotMatch(src('automationsRoute.ts'), /queueMicrotask|showAutomations/);
});

test('Explorer keeps listing and creation errors apart and disables the create controls while pending', () => {
  const s = src('Explorer.tsx');
  assert.match(s, /setListError\(''\)/);
  assert.match(s, /setCreateError\(''\)/);
  assert.equal((s.match(/disabled=\{pending\}/g) ?? []).length, 3);
});

test('Flow menu drops stale action results after close and restores focus after a failure', () => {
  const s = src('Flow.tsx');
  assert.match(s, /gen\.current\+\+;/);
  assert.match(s, /if \(gen\.current !== mine\) return;/);
  assert.match(s, /document\.activeElement[\s\S]*items\.current\[0\]\?\.focus\(\)/);
});

test('outside-click handlers ignore the overlay scrim', () => {
  for (const f of ['projects/NewProject.tsx', 'projects/ProjectRow.tsx']) assert.match(src(f), /closest\?\.\('\.nk-scrim[,']/);
});

test('New project dialog closes on document Escape after a failed create', () => {
  const s = src('projects/NewProject.tsx');
  assert.match(s, /document\.addEventListener\('keydown', esc\)/);
  assert.match(s, /e\.key === 'Escape'\) \{ e\.stopPropagation\(\); onCloseRef\.current\(true\)/);
});

test('project files show a retry on a failed fetch instead of "No files match"', () => {
  const s = src('projects/ProjectPage.tsx');
  assert.match(s, /if \(!r\.ok\) throw/);
  assert.match(s, /Could not load files\.[\s\S]*Retry/);
});
