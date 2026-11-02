import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentCardText, chatCardText, parseCardLinks, stripCardLinks } from './cardText.ts';

const origin = 'http://localhost:8790';

test('chatCardText and agentCardText follow the contract link format', () => {
  assert.equal(chatCardText('Fix the board', 'MAIN-PC:abc/def', origin), `[Fix the board](${origin}/?chat=MAIN-PC%3Aabc%2Fdef)`);
  assert.equal(agentCardText('Reviewer', 'k1', 'agent 7', origin), `[Reviewer](${origin}/?chat=k1&agent=agent%207)`);
});

test('labels drop brackets and newlines', () => {
  assert.equal(chatCardText('a [b]\nc', 'k', origin), `[a b c](${origin}/?chat=k)`);
  assert.equal(chatCardText('   ', 'k', origin), `[Untitled](${origin}/?chat=k)`);
});

test('parseCardLinks round-trips chat, agent and note links', () => {
  const text = `${chatCardText('Fix it', 'MAIN-PC:a/b', origin)} and ${agentCardText('Reviewer', 'k2', 'ag-1', origin)} see [[Canopy/Notes/Plan|Plan]] and [[Other note]]`;
  const links = parseCardLinks(text);
  assert.deepEqual(links.chats, [{ key: 'MAIN-PC:a/b', label: 'Fix it' }]);
  assert.deepEqual(links.agents, [{ key: 'k2', agentId: 'ag-1', label: 'Reviewer' }]);
  assert.deepEqual(links.notes, [{ target: 'Canopy/Notes/Plan', label: 'Plan' }, { target: 'Other note', label: 'Other note' }]);
});

test('parseCardLinks ignores plain markdown links and bad urls', () => {
  const links = parseCardLinks('[docs](https://example.com/x) [bad](http://[) plain text');
  assert.deepEqual(links, { chats: [], agents: [], notes: [] });
});

test('stripCardLinks leaves the human text', () => {
  assert.equal(stripCardLinks(`Vesktop minimize · [[Home Setup#Notes|Source needed]]`), 'Vesktop minimize');
  assert.equal(stripCardLinks(`${chatCardText('Fix it', 'k', origin)} after lunch`), 'after lunch');
  assert.equal(stripCardLinks('see [docs](https://example.com)'), 'see docs');
});
