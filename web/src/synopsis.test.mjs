import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainChatTitle, sessionTitle } from './synopsis.ts';

const t = (kind, text, extra = {}) => ({ ts: 't', kind, text, iteration: 0, ...extra });

test('a chat with no prompt is named by its first own tool step, cut at a word to one line', () => {
  const trail = [t('start', ''), t('tool', 'Read every board', { agent_id: 'a1', tool_name: 'Bash' }), t('tool', 'Find vault config paths and scratch state', { tool_name: 'Bash' }), t('say', 'Done.')];
  assert.equal(sessionTitle({ ask: null, trail }), 'Find vault config paths and scratch');
});

test('with no tool step, the first sentence of the first reply names it', () => {
  assert.equal(sessionTitle({ ask: '', trail: [t('say', 'Daily brief written. Six items need you.')] }), 'Daily brief written');
  assert.equal(sessionTitle({ ask: '', trail: [t('say', '**Usage** is rising fast: 593.5M tokens on 11-01')] }), 'Usage is rising fast: 593.5M tokens');
});

test('plainChatTitle strips markdown and leading quote markers', () => {
  assert.equal(plainChatTitle('> Astra and Fable produced the [plan](file:///tmp/x.md)'), 'Astra and Fable produced the plan');
  assert.equal(plainChatTitle('**Usage** is rising'), 'Usage is rising');
  assert.equal(plainChatTitle('> Astra [plan](</C:/x>)'), 'Astra plan');
});

test('plainChatTitle keeps hash, tilde and star in real titles', () => {
  assert.equal(plainChatTitle('Fix #91 in C#'), 'Fix #91 in C#');
  assert.equal(plainChatTitle('clean ~/Developer'), 'clean ~/Developer');
  assert.equal(plainChatTitle('2*3 grid'), '2*3 grid');
});

test('a prompt wins, and a chat with nothing to show stays New session', () => {
  assert.equal(sessionTitle({ ask: 'Fix the tree', trail: [t('tool', 'Run tests', { tool_name: 'Bash' })] }), 'Fix the tree');
  assert.equal(sessionTitle({ ask: null, trail: [t('start', ''), t('message', '  ')] }), 'New session');
});

test('reads, paths and missing text never name a chat; a Stop reply does', () => {
  const trail = [t('start', undefined), t('tool', 'C:/Users/x/.ssh/id_ed25519', { tool_name: 'Read' }), t('message', 'Backup completed. Three files saved.')];
  assert.equal(sessionTitle({ ask: null, trail }), 'Backup completed');
  assert.equal(sessionTitle({ ask: null, trail: [t('say', 'Set api_key in config.')] }), 'Set api_key in config');
});
