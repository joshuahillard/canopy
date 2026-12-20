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
  assert.match(src('./InboxView.tsx'), /if \(teamIds && !teamIds\.length\) \{ setError\(''\); setItems\(\[\]\); return; \}/);
});

test('the list loads once the teams arrive, even when hiding every team leaves the team key unchanged', () => {
  assert.match(src('./InboxView.tsx'), /\}, \[id, signedIn, waitingTeams, fetchState, f\.assignedToMe, teamKey, reload\]\);/);
});

test('the unread badge asks for every issue, matching the page default (not only assigned)', () => {
  assert.match(src('./useInboxUnread.ts'), /fetchInboxItems\(p, \{ state: 'open', mine: false \}\)/);
});

test('the Inbox page shows a connectors load error and Refresh reloads the list when it is missing', () => {
  const v = src('./InboxView.tsx');
  assert.match(v, /const \{ list, error: listError, reload: reloadList \} = useConnectors\(\);/);
  assert.match(v, /else if \(!list && listError\) body = <p role="alert"/);
  assert.match(v, /if \(!list\) void reloadList\(\);/);
});

test('hiding every team clears an old error', () => {
  assert.match(src('./InboxView.tsx'), /if \(teamIds && !teamIds\.length\) \{ setError\(''\); setItems\(\[\]\); return; \}/);
});

test('a failed GitHub items fetch stops loading and offers sign-in or retry', () => {
  const v = src('./InboxView.tsx');
  assert.match(v, /setItems\(\[\]\)/);
  assert.match(v, /inboxAuthError\(e\)/);
  assert.match(v, /SignInPanel/);
  assert.match(v, /Retry<\/Button>/);
});

test('the day view keeps day periods only when the span does not share one, ticks its clock, and ignores keys from the Join link', () => {
  const d = src('./DayView.tsx');
  assert.match(d, /formatToParts/);
  assert.doesNotMatch(d, /slice\(0, -3\)/);
  assert.match(d, /setInterval\(/);
  assert.match(d, /e\.target === e\.currentTarget/);
});

test('sign-in recovery and narrow widths skip the day layout, and a stale tab resolution is dropped', () => {
  const v = src('./InboxView.tsx');
  assert.match(v, /const day = vw >= BP_DAY && .*!authNeeded/);
  const r = src('./route.ts');
  assert.match(r, /at === nav && route\.open/);
});

test('a Linear draft posts only from the Approve and post button, after saving any edit', () => {
  const d = src('./DraftPane.tsx');
  assert.equal((d.match(/postLinearDraft\(/g) ?? []).length, 1);
  assert.match(d, /if \(dirty\) await save\(\); onPosted\(\(await postLinearDraft\(item\.id\)\)\.url\)/);
  assert.match(d, /Approve and post/);
  assert.match(d, /Save edit/);
  assert.match(d, /Drop/);
  assert.match(src('./InboxView.tsx'), /fetchLinearDrafts\(\)/);
});

test('a vault finding opens its chat in the customer folder with its own prompt first', () => {
  const v = src('./InboxView.tsx');
  assert.match(v, /newChat\(item\.cwd \|\| cwd, inboxAgentPrompt\(item, body\)\)/);
  assert.match(v, /newChat\(item\.cwd \|\| cwd, inboxAskPrompt\(item, body\)\)/);
  assert.match(src('./model/inboxAsk.ts'), /if \(item\.prompt\) return `\$\{item\.prompt\}\\n\\n\$\{description\?\.trim\(\) \?\? ''\}`\.trimEnd\(\);/);
});
