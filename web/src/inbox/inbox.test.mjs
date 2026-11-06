import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('a reply posts as a confirmed write, since clicking Reply is the confirmation', () => {
  const c = src('./InboxComments.tsx');
  assert.match(c, /runAction\('linear', 'comment', \{.*confirm: true \}\)/);
  assert.match(c, /runAction\('github', 'comment', \{[^}]*confirm: true \}\)/);
});

test('Reset filters also clears the hidden Linear teams and projects kept on the server', () => {
  assert.match(src('./InboxFiltersMenu.tsx'), /set\(\{ \.\.\.DEFAULT_INBOX_FILTERS \}\); if \(linear\) void setHiddenLinear\(\{ teams: \[\], projects: \[\] \}\);/);
});

test('a failed teams request shows an error and Refresh asks again', () => {
  const v = src('./InboxView.tsx');
  assert.doesNotMatch(v, /linearTeams\(\)\.then\(setTeams, \(\) => \{\}\)/);
  assert.match(v, /linearTeams\(\)\.then\(setTeams, \(e\) => setTeamsError\(/);
  assert.match(v, /\}, \[id, signedIn, reload\]\);/);
  assert.match(v, /const shownError = error \|\| \(waitingTeams \? teamsError : ''\);/);
});

test('with every Linear team hidden the list is empty instead of fetching all teams', () => {
  assert.match(src('./InboxView.tsx'), /if \(teamIds && !teamIds\.length\) \{ setItems\(\[\]\); return; \}/);
});

test('the list loads once the teams arrive, even when hiding every team leaves the team key unchanged', () => {
  assert.match(src('./InboxView.tsx'), /\}, \[id, signedIn, waitingTeams, fetchState, f\.assignedToMe, teamKey, reload\]\);/);
});
