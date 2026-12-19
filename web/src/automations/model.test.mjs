import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newDraft, newTrigger, triggerLabel, automationScheduleLabel, validate, toPayload, normalize, draftFromAutomation, draftFromTemplate,
  runStatus, runTriggerLabel, runChatShown, formatRunAt, formatRunDuration, nextRunPreview, TRIGGER_KINDS, withServerEnabled, ownerOf, failureStreak,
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
test('runStatus and runTriggerLabel', () => {
  assert.equal(runStatus({ status: 'done' }), 'succeeded');
  assert.equal(runStatus({ status: 'done', skipped: true }), 'skipped');
  assert.equal(runStatus({ status: 'waiting' }), 'waiting');
  assert.equal(runTriggerLabel({ trigger: 'manual', source: null }), 'Manual');
  assert.equal(runTriggerLabel({ trigger: 'scheduled', source: null }), 'Scheduled');
  assert.equal(runTriggerLabel({ trigger: 'event', source: { title: 'PR 4', url: '' } }), 'Event: PR 4');
  assert.equal(runTriggerLabel({ trigger: 'event', source: null }), 'Event');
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

test('ownerOf picks canopy, then agent, then cwd or project folder, then the first canopy', () => {
  const cs = [{ id: 'a', cwd: '/a' }, { id: 'b', projects: ['p1'] }];
  const folderOf = (p) => (p === 'p1' ? '/b' : undefined);
  assert.equal(ownerOf({ canopy: 'b', agent: 'a', cwd: '/a' }, cs, folderOf), 'b');
  assert.equal(ownerOf({ canopy: 'zz', agent: 'b', cwd: '/a' }, cs, folderOf), 'b');
  assert.equal(ownerOf({ agent: 'zz', cwd: '/a' }, cs, folderOf), 'a');
  assert.equal(ownerOf({ cwd: '/b' }, cs, folderOf), 'b');
  assert.equal(ownerOf({ cwd: '/nowhere' }, cs, folderOf), 'a');
  assert.equal(ownerOf({ cwd: '/a' }, []), null);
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

const run = (status, over = {}) => ({ id: 'r', automationId: 'a', status, startedAt: '2026-11-26T10:00:00Z', error: null, ...over });
const failedRun = (error, startedAt) => run('failed', { error, startedAt });

test('failureStreak is null under three failures', () => {
  assert.equal(failureStreak([]), null);
  assert.equal(failureStreak([failedRun('x'), failedRun('x')]), null);
});

test('failureStreak counts from the newest, ends on a success, and reports the oldest start', () => {
  const s = failureStreak([
    failedRun('boom', '2026-11-28T00:00:00Z'), failedRun('boom', '2026-11-27T00:00:00Z'), failedRun('boom', '2026-11-26T00:00:00Z'),
    run('done'), failedRun('old'),
  ]);
  assert.deepEqual(s, { count: 3, since: '2026-11-26T00:00:00Z', error: 'boom' });
});

test('failureStreak passes over active, skipped and cancelled runs', () => {
  const s = failureStreak([
    run('running'), failedRun('a'), run('done', { skipped: true }), failedRun('a'), run('cancelled'), failedRun('a', '2026-11-20T00:00:00Z'),
  ]);
  assert.equal(s.count, 3);
  assert.equal(s.since, '2026-11-20T00:00:00Z');
});

test('failureStreak ends on a newest succeeded run', () => {
  assert.equal(failureStreak([run('done'), failedRun('a'), failedRun('a'), failedRun('a')]), null);
});

test('failureStreak error is the most common first line, ties go to the newest', () => {
  assert.equal(failureStreak([failedRun('b\nstack'), failedRun('a'), failedRun('a'), failedRun('b')]).error, 'b');
  assert.equal(failureStreak([failedRun('new'), failedRun('old'), failedRun('new2')]).error, 'new');
  assert.equal(failureStreak([failedRun(null), failedRun(null), failedRun(null)]).error, '');
});

test('failureStreak is non-null at exactly three and null when a success splits two from the rest', () => {
  assert.equal(failureStreak([failedRun('a'), failedRun('a'), failedRun('a')]).count, 3);
  assert.equal(failureStreak([failedRun('a'), failedRun('a'), run('done'), failedRun('a')]), null);
});
