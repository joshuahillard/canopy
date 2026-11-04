import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scheduleLabel, validate, toPayload, TEMPLATES, applyTemplate, EMPTY_FORM, fromAutomation } from './model.ts';

const ok = { ...EMPTY_FORM, name: 'n', prompt: 'p', cwd: '/x' };

test('permission mode defaults to acceptEdits, goes in the payload and round trips', () => {
  assert.equal(EMPTY_FORM.permissionMode, 'acceptEdits');
  assert.equal(toPayload({ ...ok, permissionMode: 'plan' }).mode, 'plan');
  const a = { name: 'n', prompt: 'p', cwd: '/x', model: null, schedule: null, trigger: { kind: 'linear' }, workspace: { mode: 'current' } };
  assert.equal(fromAutomation(a).permissionMode, 'acceptEdits');
  assert.equal(fromAutomation({ ...a, mode: 'plan' }).permissionMode, 'plan');
});
test('scheduleLabel covers each kind and trigger', () => {
  assert.equal(scheduleLabel({ kind: 'hourly', minute: 5 }), 'Hourly at :05');
  assert.equal(scheduleLabel({ kind: 'daily', time: '08:00' }), 'Daily at 08:00');
  assert.equal(scheduleLabel({ kind: 'weekdays', time: '08:00' }), 'Weekdays at 08:00');
  assert.equal(scheduleLabel({ kind: 'weekly', dayOfWeek: 0, time: '10:30' }), 'Sundays at 10:30');
  assert.equal(scheduleLabel({ kind: 'daily', time: '08:00' }, { kind: 'github', event: 'pr' }), 'On each new GitHub PR');
  assert.equal(scheduleLabel({ kind: 'daily', time: '08:00' }, { kind: 'linear' }), 'On each new Linear issue');
});
test('validate accepts a good form and rejects missing fields', () => {
  assert.equal(validate(ok), null);
  assert.match(validate({ ...ok, name: ' ' }), /Name/);
  assert.match(validate({ ...ok, prompt: '' }), /Prompt/);
  assert.match(validate({ ...ok, cwd: '' }), /project/);
});
test('validate checks time, minute, weekday and workspace path', () => {
  assert.match(validate({ ...ok, time: '24:00' }), /HH:MM/);
  assert.match(validate({ ...ok, time: '9:00' }), /HH:MM/);
  assert.match(validate({ ...ok, scheduleKind: 'hourly', minute: 60 }), /Minute/);
  assert.equal(validate({ ...ok, scheduleKind: 'hourly', minute: 59, time: 'bad' }), null);
  assert.match(validate({ ...ok, scheduleKind: 'weekly', dayOfWeek: 7 }), /weekday/);
  assert.match(validate({ ...ok, workspaceMode: 'existing' }), /path/);
});
test('validate ignores the schedule for non-time triggers', () => {
  assert.equal(validate({ ...ok, triggerKind: 'github', time: 'bad' }), null);
});
test('toPayload shapes schedule, trigger and workspace', () => {
  assert.deepEqual(toPayload({ ...ok, scheduleKind: 'weekly', dayOfWeek: 0, time: '07:00', model: 'm' }), {
    name: 'n', prompt: 'p', cwd: '/x', model: 'm', mode: 'acceptEdits', schedule: { kind: 'weekly', dayOfWeek: 0, time: '07:00' },
    trigger: { kind: 'time' }, workspace: { mode: 'current' } });
  const p = toPayload({ ...ok, scheduleKind: 'hourly', minute: 15, triggerKind: 'github', workspaceMode: 'existing', workspacePath: ' /w ' });
  assert.deepEqual(p.schedule, { kind: 'hourly', minute: 15 });
  assert.deepEqual(p.trigger, { kind: 'github', event: 'pr' });
  assert.deepEqual(p.workspace, { mode: 'existing', path: '/w' });
  assert.equal(p.model, null);
});
test('templates fill the form and round trip through fromAutomation', () => {
  assert.equal(TEMPLATES.length, 3);
  assert.equal(applyTemplate('pr-review').triggerKind, 'github');
  assert.equal(applyTemplate('linear-triage').triggerKind, 'linear');
  const f = applyTemplate('repo-summary');
  assert.equal(f.time, '08:00');
  assert.equal(fromAutomation(toPayload({ ...f, cwd: '/r' })).time, '08:00');
});
