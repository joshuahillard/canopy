import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionTitle } from './synopsis.ts';

const t = (kind, text, extra = {}) => ({ ts: 't', kind, text, iteration: 0, ...extra });

test('a chat with no prompt is named by its first own tool step, cut at a word to one line', () => {
  const trail = [t('start', ''), t('tool', 'Read every board', { agent_id: 'a1' }), t('tool', 'Find vault config paths and scratch state'), t('say', 'Done.')];
  assert.equal(sessionTitle({ ask: null, trail }), 'Find vault config paths and scratch');
});

test('with no tool step, the first sentence of the first reply names it', () => {
  assert.equal(sessionTitle({ ask: '', trail: [t('say', 'Daily brief written. Six items need you.')] }), 'Daily brief written');
  assert.equal(sessionTitle({ ask: '', trail: [t('say', '**Usage** is rising fast: 593.5M tokens on 11-01')] }), 'Usage is rising fast: 593.5M tokens');
});

test('a prompt wins, and a chat with nothing to show stays New session', () => {
  assert.equal(sessionTitle({ ask: 'Fix the tree', trail: [t('tool', 'Run tests')] }), 'Fix the tree');
  assert.equal(sessionTitle({ ask: null, trail: [t('start', ''), t('message', '  ')] }), 'New session');
});
