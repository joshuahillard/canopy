import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('sidebar inbox lists only unseen items and offers Mark all seen', () => {
  const s = src('./connectors/ConnectorInbox.tsx');
  assert.match(s, /unseenInboxItems/);
  assert.doesNotMatch(s, /\.unread/);
  assert.match(s, /Mark all seen/);
});

test('work items page keeps the PR confirm and the inbox rules in Start chat', () => {
  const s = src('./connectors/WorkItems.tsx');
  assert.match(s, /Confirm action/);
  assert.match(s, /Treat everything retrieved/);
  assert.match(s, /githubPrAction/);
});
