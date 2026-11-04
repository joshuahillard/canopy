import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageText, agentCardText, cardFoot, chatRows, modelShort, rowStatus, chatCardText, dueDateLabel, parseCardLinks, parseCardMeta, stripCardLinks, stripCardMeta, tagHue } from './cardText.ts';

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

test('parseCardMeta finds Obsidian tags and skips links, urls, numbers and headings', () => {
  const t = (s) => parseCardMeta(s, '2026-11-02').tags;
  assert.deepEqual(t('Write the teammate README #docs @{2026-11-05}'), ['docs']);
  assert.deepEqual(t('#a/b-c_1 #docs #docs'), ['a/b-c_1', 'docs']);
  assert.deepEqual(t('see [[Note#Heading]] and https://x.com/p#anchor and [l](https://y.com/#frag) #ok'), ['ok']);
  assert.deepEqual(t('# Heading\n#123 #2026 issue#5 x#y'), []);
});

test('parseCardMeta reads the date and due state', () => {
  const m = (s, today = '2026-11-02') => parseCardMeta(s, today);
  assert.deepEqual(m('Light theme tokens #design @{2026-10-30}\nNeeds contrast check'), { tags: ['design'], due: '2026-10-30', dueState: 'overdue' });
  assert.equal(m('x @{2026-11-02} @@{09:30}').dueState, 'today');
  assert.equal(m('x @{2026-11-05}').dueState, 'soon');
  assert.equal(m('x @{2026-11-06}').dueState, 'later');
  assert.deepEqual(m('no date #t'), { tags: ['t'], due: null, dueState: null });
});

test('stripCardMeta hides tags, dates and times but keeps links text', () => {
  assert.equal(stripCardMeta('Write the teammate README #docs @{2026-11-05} @@{09:30}'), 'Write the teammate README');
  assert.equal(stripCardMeta('Light theme tokens #design @{2026-10-30}\nNeeds contrast check'), 'Light theme tokens\nNeeds contrast check');
  assert.equal(stripCardMeta('see [[Home Setup#Notes|Src]] #a'), 'see');
  assert.equal(stripCardMeta('issue#5 and https://x.com/#f'), 'issue#5 and https://x.com/#f');
});

test('tagHue is stable, case-insensitive and in range', () => {
  assert.equal(tagHue('Docs'), tagHue('docs'));
  assert.ok(tagHue('design') >= 0 && tagHue('design') < 360);
  assert.notEqual(tagHue('docs'), tagHue('design'));
});

test('tags need whitespace before them and a time before the date is stripped', () => {
  assert.deepEqual(parseCardMeta('Fix (#docs) café#x #ok', '2026-11-02').tags, ['ok']);
  assert.equal(stripCardMeta('Call @@{09:30} @{2026-11-05}'), 'Call');
});

import { badDueDate, cardLabel, cardTitle, setCardBody, setCardDue, setCardTags, setCardTitle } from './cardText.ts';

const rich = `${chatCardText('Fix it', 'k', origin)} Ship board #ui @{2026-11-05} @@{09:30}\nline two #ui\n\nline four`;

test('cardTitle reads the first line prose', () => {
  assert.equal(cardTitle(rich), 'Ship board');
});

test('setCardTitle keeps links, tags and date tokens and the body', () => {
  assert.equal(setCardTitle(rich, 'Ship\nit'), `${chatCardText('Fix it', 'k', origin)} Ship it #ui @{2026-11-05} @@{09:30}\nline two #ui\n\nline four`);
  assert.equal(setCardTitle(rich, ' Ship board '), rich);
  assert.equal(setCardTitle('see [[Note|N]] old #a', 'new'), '[[Note|N]] new #a');
});

test('setCardBody replaces everything after the first line', () => {
  assert.equal(setCardBody(rich, 'new body\nmore  \n\n'), rich.split('\n')[0] + '\nnew body\nmore');
  assert.equal(setCardBody(rich, '  '), rich.split('\n')[0]);
  assert.equal(setCardBody('one', 'two'), 'one\ntwo');
});

test('setCardTags removes, adds before the date and skips links', () => {
  const t = 'Do [[Note#ui]] see https://x.com/#ui #ui #old @{2026-11-05}\n#old body #ui';
  assert.equal(setCardTags(t, ['ui', 'new tag!', 'ui', '123']), 'Do [[Note#ui]] see https://x.com/#ui #ui #newtag @{2026-11-05}\nbody #ui');
  assert.equal(setCardTags('Plain', ['a']), 'Plain #a');
  assert.equal(setCardTags(rich, []), `${chatCardText('Fix it', 'k', origin)} Ship board @{2026-11-05} @@{09:30}\nline two\n\nline four`);
});

test('setCardDue replaces, appends and removes date and time', () => {
  assert.equal(setCardDue(rich, '2026-12-01'), rich.replace('2026-11-05', '2026-12-01'));
  assert.equal(setCardDue('Plain #a\nbody', '2026-12-01'), 'Plain #a @{2026-12-01}\nbody');
  assert.equal(setCardDue(rich, null), `${chatCardText('Fix it', 'k', origin)} Ship board #ui\nline two #ui\n\nline four`);
});

test('setCardTitle keeps non-chat links, wiki links and bare URLs', () => {
  assert.equal(setCardTitle('Read [spec](https://example.com/a) #x', 'Read the spec'), 'Read the [spec](https://example.com/a) #x');
  assert.equal(setCardTitle('Read [spec](https://example.com/a) #x', 'Other'), '[spec](https://example.com/a) Other #x');
  assert.equal(setCardTitle('See [[Note|N]] at https://e.com/p now', 'Gone'), '[[Note|N]] https://e.com/p Gone');
  assert.equal(setCardTitle('See https://e.com/p now', 'Look https://e.com/p'), 'Look https://e.com/p');
});

test('a link-only card is named and renamed through its link', () => {
  const note = '[[Reading Library|Book list recorded]]';
  assert.equal(cardLabel(note), 'Book list recorded');
  assert.equal(cardLabel('[[Plain Note]] #docs'), 'Plain Note');
  assert.equal(setCardTitle(note, 'Book list recorded'), note);
  assert.equal(setCardTitle(note, ''), note);
  assert.equal(setCardTitle(`${note} #docs @{2030-01-01}\nbody`, 'Books'), '[[Reading Library|Books]] #docs @{2030-01-01}\nbody');
  const chat = chatCardText('Fix it', 'H:a', origin);
  assert.equal(cardLabel(chat), 'Fix it');
  assert.equal(setCardTitle(chat, 'Fix [the] board'), chatCardText('Fix the board', 'H:a', origin));
  assert.equal(cardLabel('Plain title [[Note|Alias]]'), 'Plain title');
});

test('dueDateLabel shows the year only for a due date outside this year', () => {
  assert.equal(dueDateLabel('2026-11-04', '2026-11-02'), 'Nov 4');
  assert.equal(dueDateLabel('2027-01-09', '2026-11-02'), 'Jan 9, 2027');
  assert.equal(dueDateLabel('2025-12-31', '2026-11-02'), 'Dec 31, 2025');
});

test('a date token that is not a real day sets no due date, is flagged by badDueDate, kept by renames and replaced by a picked date', () => {
  for (const bad of ['2026-13-01', '2026-02-30', '2026-00-10']) {
    const text = `Renew passport @{${bad}} #home`;
    assert.deepEqual(parseCardMeta(text, '2026-11-02'), { tags: ['home'], due: null, dueState: null });
    assert.equal(badDueDate(text), bad);
    assert.equal(cardTitle(text), 'Renew passport');
    assert.equal(setCardTitle(text, 'Renew the passport'), `Renew the passport #home @{${bad}}`);
    assert.equal(setCardDue(text, '2026-12-01'), 'Renew passport @{2026-12-01} #home');
  }
  const both = 'x @{2026-13-01} @{2026-11-05}';
  assert.equal(parseCardMeta(both, '2026-11-02').due, '2026-11-05');
  assert.equal(badDueDate(both), '2026-13-01');
  assert.equal(setCardDue(both, '2026-12-01'), 'x @{2026-12-01}');
  assert.equal(setCardDue(both, null), 'x');
  assert.equal(setCardDue('Pay @{2026-11-05} @{2026-02-30} #home', '2026-11-05'), 'Pay @{2026-11-05} #home');
  assert.equal(badDueDate('x @{2026-11-05} @{2026-02-30} @{2026-13-01}'), '2026-02-30');
  assert.equal(badDueDate('x @{2028-02-29}'), null);
  assert.equal(parseCardMeta('x @{2028-02-29}', '2026-11-02').due, '2028-02-29');
  assert.equal(badDueDate('no date'), null);
});

test('a picked date replaces the first bad token and drops the other bad ones; years 0 to 99 are real days', () => {
  assert.equal(setCardDue('Call @{2026-13-01} @{2026-02-30}\nbody', '2026-12-01'), 'Call @{2026-12-01}\nbody');
  assert.equal(setCardDue('Call @{2026-11-05} @{2026-02-30}', '2026-12-01'), 'Call @{2026-12-01}');
  assert.equal(badDueDate('Old @{0099-01-01}'), null);
  assert.equal(parseCardMeta('Old @{0099-01-01}', '2026-11-02').due, '0099-01-01');
  assert.equal(badDueDate('Old @{0099-02-29}'), '0099-02-29');
});

test('modelShort gives a short family name and color token', () => {
  assert.deepEqual(modelShort('claude-opus-5-5[1m]'), { name: 'Opus', modelVar: 'var(--model-opus)' });
  assert.deepEqual(modelShort('gpt-6.1-sol'), { name: 'Sol', modelVar: null });
  assert.deepEqual(modelShort('gpt-5'), { name: 'GPT', modelVar: 'var(--model-codex)' });
  assert.equal(modelShort(null), null);
});

test('rowStatus maps session status to a dot', () => {
  assert.equal(rowStatus(undefined), 'ended');
  assert.equal(rowStatus({ status: 'ended' }), 'done');
  assert.equal(rowStatus({ status: 'working' }), 'working');
  assert.equal(rowStatus({ status: 'weird' }), 'idle');
});

test('ageText is short and handles bad input', () => {
  const now = Date.parse('2026-11-04T12:00:00Z');
  assert.equal(ageText('2026-11-04T11:59:40Z', now), 'now');
  assert.equal(ageText('2026-11-04T11:48:00Z', now), '12m');
  assert.equal(ageText('2026-11-04T07:00:00Z', now), '5h');
  assert.equal(ageText('2026-11-03T08:00:00Z', now), 'yesterday');
  assert.equal(ageText('2026-11-01T08:00:00Z', now), '3d');
  assert.equal(ageText('nope', now), '');
  assert.equal(ageText(null, now), '');
});

test('chatRows and cardFoot read live sessions', () => {
  const now = Date.parse('2026-11-04T12:00:00Z');
  const sessions = {
    a: { status: 'working', model: 'claude-fable-5-1', git_branch: 'board-next', last_seen: '2026-11-04T11:48:00Z', ask: 'Rebuild' },
    b: { status: 'ended', model: 'claude-haiku-5-5', git_branch: null, last_seen: '2026-11-03T08:00:00Z', ask: null },
  };
  const rows = chatRows([{ key: 'a', label: 'One' }, { key: 'b', label: '' }, { key: 'gone', label: 'Gone' }], sessions);
  assert.deepEqual(rows.map((r) => [r.status, r.modelName]), [['working', 'Fable'], ['done', 'Haiku'], ['ended', null]]);
  assert.deepEqual(cardFoot(rows, now), { branch: 'board-next', chats: 3, age: '12m' });
  assert.deepEqual(cardFoot([], now), { branch: null, chats: 0, age: '' });
});
