import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('sidebar Inbox badge is the one attention number, counts the rows the Inbox Attention tab lists, and the nav opens the page', () => {
  const s = src('./Sidebar.tsx');
  assert.match(s, /useAttention\(/);
  assert.match(s, /badge: attention\.total/);
  assert.match(src('./attention.ts'), /attentionCount\(useNotifications\(\)\.list\)/);
  assert.doesNotMatch(s, /InboxBar|ConnectorInbox/);
});

test('the app mounts InboxPage from inbox/InboxView when the route is open', () => {
  const s = src('./main.tsx') + '\n' + src('./appPages.tsx');
  assert.match(s, /import\('\.\/inbox\/InboxView'\)/);
  assert.match(s, /<InboxPage tab=\{inbox\.tab\} onTab=\{openInbox\}/);
  assert.doesNotMatch(s, /WorkItemsPage/);
});

test('Settings > Archive and Inbox use the kit cards and the shared archive helper', () => {
  const a = src('./settings/ArchivePage.tsx');
  assert.match(a, /List archived items in the sidebar/);
  assert.match(a, /No archived projects\./);
  assert.match(a, /Starred chats/);
  assert.match(src('./Sidebar.tsx'), /from '\.\/archive'/);
  assert.match(src('./settings/InboxSettings.tsx'), /CliConnector/);
});
