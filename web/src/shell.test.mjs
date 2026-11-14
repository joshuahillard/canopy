import { register } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The sources import each other without extensions; let node find .ts.
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(s, c, next) {
  try { return await next(s, c); } catch (e) {
    if (!s.startsWith('.')) throw e;
    try { return await next(s + '.ts', c); } catch {}
    throw e;
  }
}`));
const { rowKeyOf, chatLabel, unconfirmedPicks, addTab, pruneTabs, tabsToClose } = await import('./shell.ts');
// A Windows checkout has CRLF line ends; the patterns below use \n.
const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const mainSrc = () => src('./main.tsx') + '\n' + src('./appRoute.ts');

const lives = [{ id: 'a1', host: 'MAIN-PC', claudeSessionId: 's-9' }, { id: 'b2', host: 'MAIN-PC', claudeSessionId: null }];
const sessions = {
  'MAIN-PC:s-9': { key: 'MAIN-PC:s-9', host: 'MAIN-PC', session_id: 's-9' },
  'STREAM-PC:s-9': { key: 'STREAM-PC:s-9', host: 'STREAM-PC', session_id: 's-9' },
};

test('a chat opened as live:<id> resolves to its hook row on the same machine', () => {
  assert.equal(rowKeyOf('live:a1', lives, sessions), 'MAIN-PC:s-9');
  assert.equal(rowKeyOf('live:a1', [{ ...lives[0], host: 'STREAM-PC' }], sessions), 'STREAM-PC:s-9');
});
test('hook keys and chats with no hook yet keep their own key', () => {
  assert.equal(rowKeyOf('MAIN-PC:s-9', lives, sessions), 'MAIN-PC:s-9');
  assert.equal(rowKeyOf('live:b2', lives, sessions), 'live:b2');
});
test('the label follows the sidebar row title, then the first ask', () => {
  assert.equal(chatLabel({ title: 'Renamed' }, 'fix the build'), 'Renamed');
  assert.equal(chatLabel({ title: '[Docs](http://x)' }, null), 'Docs');
  assert.equal(chatLabel(undefined, 'fix the build'), 'fix the build');
  assert.equal(chatLabel(undefined, '  '), 'New chat');
});

test('a project pick is dropped once the server row carries it, so a later move from elsewhere shows', () => {
  const picks = { 'MAIN-PC:a': { project: 'canopy', root: 'C:\\Dev\\canopy' }, 'MAIN-PC:b': { project: 'vault', root: 'C:/Vault' } };
  const waiting = [{ key: 'MAIN-PC:a', project: 'Unsorted', root: null }, { key: 'MAIN-PC:b', project: 'Unsorted', root: null }];
  assert.equal(unconfirmedPicks(picks, waiting), picks);
  const left = unconfirmedPicks(picks, [{ key: 'MAIN-PC:a', project: 'canopy', root: 'C:/Dev/canopy' }, waiting[1]]);
  assert.deepEqual(Object.keys(left), ['MAIN-PC:b']);
  assert.match(src('./Sidebar.tsx'), /setProjectOf\(\(m\) => unconfirmedPicks\(m, merged\)\)/);
});

test('the shell resolves live:<id> chats through rowKeyOf for the session, tabs, title and sidebar highlight', () => {
  const main = src('./main.tsx');
  assert.match(main, /resolveStatusSession\(state, lives, row, chatKey\)/);
  assert.match(main, /chatLabel\(row, state\.sessions\[key\]\?\.ask\)/);
  assert.doesNotMatch(main, /session_id === managed\.claudeSessionId/);
  const tabs = src('./Tabs.tsx');
  assert.match(tabs, /workingKeys\.has\(rowKey\)/);
  assert.doesNotMatch(tabs, /function tabTitle/);
  assert.match(src('./Sidebar.tsx'), /const activeKey = p\.activeKey && rowKeyOf\(p\.activeKey, lives, p\.state\.sessions\)/);
});

test('the address is not rewritten when it is already right', () => {
  assert.match(mainSrc(), /if \(url === location\.search\) return;\n  if \(push\) history\.pushState/);
});

test('a deleted chat closes its tab under either key', () => {
  assert.match(src('./main.tsx'), /const tab = openTabFor\(tabKeysRef\.current, key, lives, state\.sessions\);\n\s+if \(tab\) closeTab\(tab\);/);
});

test('picking a worker in the palette opens its chat and shows the worker', () => {
  assert.match(src('./main.tsx'), /onPick=\{\(key, agentId\) => \{[^}]*openChat\(key\);[^}]*canopy:show-agent/);
});

test('Ctrl+W and Ctrl+Tab act only on a visible chat and never inside the terminal', () => {
  const main = src('./main.tsx');
  assert.match(main, /if \(\(e\.target as Element \| null\)\?\.closest\?\.\('\.term-panel'\)\) return;/);
  assert.match(main, /if \(close && chatShownRef\.current\)/);
  assert.match(main, /id === 'close-tab' && chatShownRef\.current/);
});

test('Back and Ctrl+Tab leave the New chat screen', () => {
  const main = src('./main.tsx');
  assert.equal(main.match(/setNewChatPage\(null\);\n\s+const route = parseRoute\(\);/g)?.length, 1);
  assert.match(main, /setNewChatPage\(null\);\n\s+setActive\(next\);\n\s+pushRoute\(\{ active: next/);
});

test('a chat continued on another PC opens as just created, and the move menu clears on errors it throws', () => {
  const side = src('./Sidebar.tsx');
  assert.match(side, /p\.onOpen\(liveKey\(info\.id\), true\)/);
  assert.match(side, /Promise\.resolve\(\)\.then\(\(\) => sessionHandoff\(handoffBody\(r, to, skipGit\)\)\)/);
  assert.match(src('./main.tsx'), /onOpen=\{\(key, justCreated\) => \{ openChat\(key, justCreated\);/);
});

test('the no-remote confirm card closes the chat menu so Move anyway can be clicked', () => {
  assert.match(src('./Sidebar.tsx'), /setHandoffConfirm\(\{ key: r\.key, to, folder: baseName\(r\.cwd\) \|\| r\.cwd \}\);\n\s+setMenuKey\(null\);/);
});

test('the Working stage filter uses the same working test as the Working tray', () => {
  assert.match(src('./Sidebar.tsx'), /chatFilter\.stages\.includes\(heldKeys\.has\(r\.key\) \? 'working' : r\.status\)/);
});

test('rename, archive and project moves report a failed server call', () => {
  const side = src('./Sidebar.tsx');
  assert.match(side, /notify\(`Could not rename chat: /);
  assert.match(side, /notify\(`Could not \$\{on \? 'archive' : 'unarchive'\} chat: /);
  assert.match(side, /notify\(`Could not move chat to project: /);
  assert.doesNotMatch(src('./sidebarMenus.tsx'), /fetch\('api\/chats\/project'/);
});

test('menu arrow keys skip greyed-out items', () => {
  assert.match(src('./sidebarMenus.tsx'), /\[role=menuitem\]:not\(:disabled\)/);
});

test('Home lists and counts chats with the archive and delete flags the sidebar uses', () => {
  const home = src('./Home.tsx');
  assert.match(home, /useArchivedKeys\(\)/);
  assert.match(home, /useDeletedKeys\(\)/);
  assert.doesNotMatch(home, /storedKeys|m\?\.waitingOnYou/);
  assert.match(home, /const attention = chats\.filter\(chat => !chat\.archived &&/);
});

test('a data set widget uses the data set range when it is a preset', () => {
  assert.match(src('./Home.tsx'), /const rng: UsageRange = set \? \(set\.range === 'custom' \? 'all' : set\.range\) : rangeOf\(id\);/);
});

test('addTab skips headless chats and reuses the tab a chat already has under another key', () => {
  const s = { ...sessions, 'MAIN-PC:bot': { key: 'MAIN-PC:bot', host: 'MAIN-PC', session_id: 'b', headless: true } };
  assert.deepEqual(addTab(['x'], 'MAIN-PC:bot', lives, s), ['x']);
  assert.deepEqual(addTab(['live:a1'], 'MAIN-PC:s-9', lives, s), ['live:a1']);
  assert.deepEqual(addTab(['x'], 'MAIN-PC:s-9', lives, s), ['x', 'MAIN-PC:s-9']);
});
test('pruneTabs drops headless chats and later alias duplicates, else returns the same array', () => {
  const s = { ...sessions, 'MAIN-PC:bot': { key: 'MAIN-PC:bot', host: 'MAIN-PC', session_id: 'b', headless: true } };
  assert.deepEqual(pruneTabs(['live:a1', 'MAIN-PC:bot', 'MAIN-PC:s-9', 'y'], lives, s), ['live:a1', 'y']);
  const same = ['live:a1', 'y'];
  assert.equal(pruneTabs(same, lives, s), same);
});
test('tabsToClose picks the tabs each menu mode removes', () => {
  const t = ['a', 'b', 'c', 'd'];
  assert.deepEqual(tabsToClose(t, 'b', 'this'), ['b']);
  assert.deepEqual(tabsToClose(t, 'b', 'others'), ['a', 'c', 'd']);
  assert.deepEqual(tabsToClose(t, 'b', 'right'), ['c', 'd']);
  assert.deepEqual(tabsToClose(t, 'b', 'left'), ['a']);
  assert.deepEqual(tabsToClose(t, 'b', 'all'), t);
});

test('window title: pages beat the chat that is still active underneath', async () => {
  const fn = src('./appRoute.ts').match(/export const windowTitle = [\s\S]*?\n};/)[0].replace(/: WindowTitleIn|: string/g, '');
  const { windowTitle } = await import('data:text/javascript,' + encodeURIComponent(fn));
  const base = { settingsOpen: false, boardOpen: false, inboxOpen: false, home: false, archived: false, chatLabel: 'Fix bug' };
  assert.equal(windowTitle(base), 'Fix bug - Canopy');
  assert.equal(windowTitle({ ...base, inboxOpen: true }), 'Inbox - Canopy');
  assert.equal(windowTitle({ ...base, boardOpen: true, inboxOpen: true }), 'Board - Canopy');
  assert.equal(windowTitle({ ...base, settingsOpen: true, boardOpen: true, inboxOpen: true }), 'Settings - Canopy');
  assert.equal(windowTitle({ ...base, home: true, archived: true }), 'Archived - Canopy');
  assert.equal(windowTitle({ ...base, home: true, archived: true, automationsOpen: true }), 'Automations - Canopy');
  assert.equal(windowTitle({ ...base, home: true, canopyName: 'Garden' }), 'Garden - Canopy');
  assert.equal(windowTitle({ ...base, home: true }), 'Home - Canopy');
});
