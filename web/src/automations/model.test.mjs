import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newDraft, newTrigger, triggerLabel, automationScheduleLabel, validate, toPayload, normalize, draftFromAutomation, draftFromTemplate,
  runStatus, runChatShown, formatRunAt, formatRunDuration, nextRunPreview, TRIGGER_KINDS, withServerEnabled, ownerOf,
  statusWord, promptBody, whatItDoes, nextLine, scopeRuns, runLink, PAUSED,
} from './model.ts';

const ok = { ...newDraft('/x'), name: 'n', prompt: 'p' };
const t = (over) => ({ ...newTrigger('time'), ...over });

test('triggerLabel reads as a sentence for each kind', () => {
  assert.equal(triggerLabel(t({ scheduleKind: 'hourly', minute: 5 })), 'Every hour at :05');
  assert.equal(triggerLabel(t({ scheduleKind: 'daily', time: '09:00' })), 'Every day at 09:00');
  assert.equal(triggerLabel(t({ scheduleKind: 'weekdays', time: '08:30' })), 'Every weekday at 08:30');
  assert.equal(triggerLabel(t({ scheduleKind: 'weekly', dayOfWeek: 0, time: '10:30' })), 'Every Sunday at 10:30');
  const gh = { ...newTrigger('github'), event: 'pull_request_opened', repo: 'o/r' };
  assert.equal(triggerLabel(gh), 'When a pull request is opened in o/r');
  assert.equal(triggerLabel({ ...newTrigger('linear') }), 'When an issue is created');
});
test('automationScheduleLabel shows the first trigger and a count', () => {
  assert.equal(automationScheduleLabel({ triggers: [] }), 'No triggers');
  assert.equal(automationScheduleLabel({ triggers: [t({})] }), 'Every day at 09:00');
  assert.equal(automationScheduleLabel({ triggers: [t({}), newTrigger('linear')] }), 'Every day at 09:00 +1');
});
test('validate accepts a good draft and rejects bad fields', () => {
  assert.equal(validate(ok), null);
  assert.match(validate({ ...ok, name: ' ' }), /Name/);
  assert.match(validate({ ...ok, prompt: '' }), /Prompt/);
  assert.match(validate({ ...ok, cwd: '' }), /project/);
  assert.match(validate({ ...ok, triggers: [] }), /trigger/);
  assert.match(validate({ ...ok, triggers: [t({ time: '24:00' })] }), /HH:MM/);
  assert.match(validate({ ...ok, triggers: [t({ scheduleKind: 'hourly', minute: 60 })] }), /Minute/);
  assert.equal(validate({ ...ok, triggers: [t({ scheduleKind: 'hourly', minute: 59, time: 'bad' })] }), null);
  assert.match(validate({ ...ok, triggers: [t({ scheduleKind: 'weekly', dayOfWeek: 7 })] }), /weekday/);
  assert.match(validate({ ...ok, workspaceMode: 'existing' }), /path/);
  assert.match(validate({ ...ok, triggers: [newTrigger('jira')] }), /No connector/);
  assert.equal(validate({ ...ok, triggers: [newTrigger('github')] }), null);
  assert.equal(TRIGGER_KINDS.filter((k) => !k.supported).length, 3);
});
test('normalize builds triggers from a legacy record', () => {
  const base = { id: 'a', name: 'n', prompt: 'p', cwd: '/x', model: null, enabled: true, workspace: { mode: 'current' } };
  const time = normalize({ ...base, trigger: { kind: 'time' }, schedule: { kind: 'weekly', dayOfWeek: 2, time: '07:15' } });
  assert.equal(time.triggers.length, 1);
  assert.deepEqual([time.triggers[0].kind, time.triggers[0].scheduleKind, time.triggers[0].dayOfWeek, time.triggers[0].time], ['time', 'weekly', 2, '07:15']);
  assert.equal(time.missedRunGraceMinutes, 120);
  assert.equal('trigger' in time || 'schedule' in time, false);
  const gh = normalize({ ...base, trigger: { kind: 'github', event: 'pr' }, schedule: null });
  assert.deepEqual([gh.triggers[0].kind, gh.triggers[0].event], ['github', 'pull_request_opened']);
  assert.equal(normalize({ ...base, trigger: { kind: 'linear' } }).triggers[0].event, 'issue_created');
});
test('normalize keeps a new-shape record', () => {
  const a = normalize({ id: 'a', triggers: [{ id: 'x', kind: 'linear', event: 'issue_created' }], missedRunGraceMinutes: 30 });
  assert.equal(a.triggers[0].id, 'x');
  assert.equal(a.triggers[0].repo, '');
  assert.equal(a.missedRunGraceMinutes, 30);
});
test('toPayload and draftFromAutomation round trip', () => {
  const d = { ...ok, model: 'm', permissionMode: 'plan', workspaceMode: 'existing', workspacePath: ' /w ', description: ' d ', triggers: [t({ time: '07:00' }), newTrigger('github')] };
  const p = toPayload(d);
  assert.equal(p.mode, 'plan');
  assert.deepEqual(p.workspace, { mode: 'existing', path: '/w' });
  assert.equal(p.description, 'd');
  assert.equal(toPayload({ ...ok }).model, null);
  const back = draftFromAutomation(normalize({ id: 'z', created: 'c', ...p }));
  assert.deepEqual({ ...back, id: undefined }, { ...d, canopy: null, workspacePath: '/w', description: 'd', id: undefined });
  assert.equal(back.id, 'z');
});
test('draftFromTemplate fills the draft and the first trigger', () => {
  const d = draftFromTemplate({ name: 'N', description: 'D', prompt: 'P', trigger: { kind: 'time', event: 'schedule', scheduleKind: 'weekly', time: '10:00', dayOfWeek: 1 } }, '/r');
  assert.equal(d.cwd, '/r');
  assert.equal(triggerLabel(d.triggers[0]), 'Every Monday at 10:00');
  assert.equal(validate(d), null);
});
test('runStatus', () => {
  assert.equal(runStatus({ status: 'done' }), 'succeeded');
  assert.equal(runStatus({ status: 'done', skipped: true }), 'skipped');
  assert.equal(runStatus({ status: 'waiting' }), 'waiting');
});
test('formatRunDuration matches the history list', () => {
  const at = (ms) => new Date(Date.UTC(2026, 0, 1) + ms).toISOString();
  const run = (status, s, e) => ({ status, startedAt: at(s), endedAt: e == null ? null : at(e) });
  assert.equal(formatRunDuration(run('done', 0, 30_000)), '< 1m');
  assert.equal(formatRunDuration(run('done', 0, 5 * 60_000)), '5m');
  assert.equal(formatRunDuration(run('done', 0, 120 * 60_000)), '2h');
  assert.equal(formatRunDuration(run('done', 0, 135 * 60_000)), '2h 15m');
  assert.equal(formatRunDuration(run('running', 0, null), Date.UTC(2026, 0, 1) + 10 * 60_000), '10m');
  assert.equal(formatRunDuration(run('done', 5, null)), '—');
  assert.equal(formatRunDuration(run('done', 10, 5)), '—');
});
test('formatRunAt and nextRunPreview use day month, 24h time', () => {
  const d = new Date(2026, 10, 4, 9, 5);
  assert.match(formatRunAt(d.getTime()), /^4 \S+, 09:05$/);
  assert.equal(formatRunAt(null), '—');
  assert.equal(formatRunAt('nope'), '—');
  assert.match(nextRunPreview(d.toISOString()), /^Next run .*4.*, 09:05/);
});
test('new drafts start paused', () => {
  assert.equal(newDraft('/x').enabled, false);
});

test('runChatShown matches the chats the server lists: posted or waiting for input only', () => {
  const run = { sessionId: 's1', posted: false, needsInput: false };
  assert.equal(runChatShown(run), false);
  assert.equal(runChatShown({ ...run, posted: true }), true);
  assert.equal(runChatShown({ ...run, needsInput: true }), true);
  assert.equal(runChatShown({ ...run, sessionId: null, posted: true }), false);
});

test('withServerEnabled takes the list switch value but keeps an enabled change made while saving', () => {
  const off = { ...ok, enabled: false };
  const on = { ...ok, enabled: true };
  // Paused from the list with no editor change: both follow the server.
  assert.deepEqual(withServerEnabled(on, on, false), [off, off]);
  // Enabled and saved, then switched off again before the save returned: the newer edit stays and the editor is dirty.
  assert.deepEqual(withServerEnabled(off, on, true), [off, on]);
});

test('ownerOf prefers owner, then canopy, agent, folder, and has no fallback', () => {
  const cs = [{ id: 'a', cwd: '/a' }, { id: 'b', projects: ['p1'] }];
  const folderOf = (p) => (p === 'p1' ? '/b' : undefined);
  assert.equal(ownerOf({ owner: 'b', canopy: 'a', cwd: '/a' }, cs, folderOf), 'b');
  assert.equal(ownerOf({ owner: 'zz', canopy: 'b', agent: 'a', cwd: '/a' }, cs, folderOf), 'b');
  assert.equal(ownerOf({ canopy: 'zz', agent: 'b', cwd: '/a' }, cs, folderOf), 'b');
  assert.equal(ownerOf({ agent: 'zz', cwd: '/a' }, cs, folderOf), 'a');
  assert.equal(ownerOf({ cwd: '/b' }, cs, folderOf), 'b');
  assert.equal(ownerOf({ cwd: '/nowhere' }, cs, folderOf), null);
  assert.equal(ownerOf({ cwd: '/a' }, []), null);
});

test('statusWord names each state', () => {
  assert.deepEqual(statusWord(null), { word: 'Not run yet', tone: 'none' });
  assert.deepEqual(statusWord({ status: 'done' }), { word: 'Worked', tone: 'ok' });
  assert.deepEqual(statusWord({ status: 'done', skipped: true }), { word: 'Nothing to report', tone: 'quiet' });
  assert.deepEqual(statusWord({ status: 'attention' }), { word: 'Needs you', tone: 'warn' });
  assert.deepEqual(statusWord({ status: 'failed' }), { word: 'Failed', tone: 'bad' });
  assert.deepEqual(statusWord({ status: 'running' }), { word: 'Running', tone: 'live' });
  assert.deepEqual(statusWord({ status: 'waiting' }), { word: 'Waiting on you', tone: 'warn' });
  assert.deepEqual(statusWord({ status: 'cancelled' }), { word: 'Cancelled', tone: 'quiet' });
});

test('promptBody strips the leading house-rules preamble', () => {
  assert.equal(promptBody('Read the Shared Rules.md and your Roots first.\n\nCheck the board.\nReport back.'), 'Check the board.\nReport back.');
  assert.equal(promptBody('Read the Shared Rules.md and your Roots first. Check the board.'), 'Check the board.');
  assert.equal(promptBody('Check the board. Read Roots later.'), 'Check the board. Read Roots later.');
  assert.equal(promptBody('  Plain prompt.  '), 'Plain prompt.');
  assert.equal(promptBody('Read the Shared Rules.md and your Roots first. This run uses the current owner Desk.\n\nCheck the board.'), 'Check the board.');
});

test('whatItDoes prefers the description, else the first sentence of the prompt body', () => {
  assert.equal(whatItDoes({ description: '  Checks the board. ', prompt: 'x' }), 'Checks the board.');
  assert.equal(whatItDoes({ prompt: 'Read the Shared Rules.md and your Roots first.\n\nCheck the board for stale cards. Then report.' }), 'Check the board for stale cards.');
  assert.equal(whatItDoes({ description: ' ', prompt: 'One line no stop' }), 'One line no stop');
});

test('nextLine reads Paused, Next, Watching for, or No schedule', () => {
  const now = Date.parse('2026-12-01T08:00:00');
  const time = newTrigger('time');
  const gh = { ...newTrigger('github'), event: 'issue_opened' };
  assert.equal(PAUSED, 'Paused');
  assert.equal(nextLine({ enabled: false, nextDue: null, triggers: [time] }, now), 'Paused');
  assert.equal(nextLine({ enabled: true, nextDue: '2026-12-01T08:30:00', triggers: [time] }, now), 'Next in 30 min');
  assert.match(nextLine({ enabled: true, nextDue: '2026-12-02T07:00:00', triggers: [time] }, now), /^Next 7:00.*tomorrow$/);
  assert.equal(nextLine({ enabled: true, nextDue: null, triggers: [gh] }, now), 'Watching for an issue is opened');
  assert.equal(nextLine({ enabled: true, nextDue: null, triggers: [] }, now), 'No schedule');
});

test('scopeRuns keeps the runs of automations a Canopy owns', () => {
  const cs = [{ id: 'a' }, { id: 'b' }];
  const autos = [{ id: 'x', owner: 'a', cwd: '/' }, { id: 'y', owner: 'b', cwd: '/' }, { id: 'z', cwd: '/' }];
  const runs = [{ automationId: 'x' }, { automationId: 'y' }, { automationId: 'z' }, { automationId: 'x' }];
  assert.equal(scopeRuns(runs, autos, null, cs).length, 4);
  assert.deepEqual(scopeRuns(runs, autos, 'a', cs), [runs[0], runs[3]]);
  assert.deepEqual(scopeRuns(runs, autos, 'b', cs), [runs[1]]);
});

test('runLink opens the cloud url, else the local chat, else nothing', () => {
  assert.deepEqual(runLink({ url: 'https://c/1', sessionId: 's' }), { kind: 'url', href: 'https://c/1' });
  assert.deepEqual(runLink({ sessionId: 's1' }), { kind: 'chat', href: '?chat=live%3As1' });
  assert.equal(runLink({ sessionId: null }), null);
});

test('a run waiting for approval keeps its elapsed duration', () => {
  const startedAt = '2026-11-08T05:00:00.000Z';
  const now = Date.parse(startedAt) + 12 * 60_000;
  assert.equal(formatRunDuration({ status: 'waiting', startedAt, endedAt: null }, now), '12m');
});

test('a connector with events becomes a trigger kind, and replaces a placeholder of the same id', async () => {
  const { setConnectorTriggers, triggerKinds, triggerEvents, newTrigger, triggerLabel, validate: check } = await import('./model.ts');
  setConnectorTriggers([{ id: 'zendesk', name: 'Zendesk', events: [{ name: 'ticket_created', label: 'New ticket' }] }, { id: 'jira', name: 'Jira', events: [{ name: 'issue', label: 'Issue created' }] }]);
  assert.equal(triggerKinds().filter((k) => k.supported).length, 5);
  assert.deepEqual(triggerEvents('zendesk'), [{ id: 'ticket_created', phrase: 'new ticket' }]);
  const t = { ...newTrigger('zendesk'), actor: 'ann' };
  assert.equal(t.event, 'ticket_created');
  assert.equal(triggerLabel(t), 'When new ticket by ann');
  assert.equal(check({ name: 'a', prompt: 'p', cwd: '/x', triggers: [t], missedRunGraceMinutes: 0, workspaceMode: 'current', workspacePath: '' }), null);
  setConnectorTriggers([]);
});
