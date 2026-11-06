import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completeTrail, dispatchTask, fullTrailText, savedTrail } from './trailText.ts';

test('say uses full text and the clipped Stop message is dropped', () => {
  const long = 'x'.repeat(900);
  const trail = [
    { ts: 't1', kind: 'ask', text: 'hi' },
    { ts: 't2', kind: 'say', text: long.slice(0, 500) },
    { ts: 't3', kind: 'message', text: long.slice(0, 500) },
  ];
  const out = fullTrailText(trail, new Map([['t2', long]]));
  assert.deepEqual(out.map(t => [t.kind, t.text.length]), [['ask', 2], ['say', 900]]);
});

test('message with no matching say is kept', () => {
  const out = fullTrailText([{ ts: 't', kind: 'message', text: 'only' }], new Map());
  assert.equal(out.length, 1);
});

test('saved history retains more than 200 rows and complete prompts, messages and dispatches', () => {
  const text = '**Tested in a scratch directory.**\n' + 'Full sentence. '.repeat(90);
  const events = Array.from({ length: 650 }, (_, i) => ({ ts: String(i), event: 'AssistantText', text }));
  events.unshift({ ts: 'ask', event: 'UserPromptSubmit', prompt: text });
  events.push({ ts: 'dispatch', event: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'task1', tool_input: { prompt: text } });
  events.push({ ts: 'stop', event: 'Stop', last_assistant_message: text });
  const trail = savedTrail(events);
  assert.equal(trail.length, 654);
  assert.equal(trail[0].text, text);
  assert.equal(trail[650].text, text);
  assert.equal(trail.at(-2).kind, 'dispatch');
  assert.equal(trail.at(-2).text, text);
  assert.equal(trail.at(-1).text, text);
});

test('full Stop restores a capture-limited assistant message without a duplicate', () => {
  const text = 'The entire reply. '.repeat(200);
  const trail = savedTrail([
    { ts: 'say', event: 'AssistantText', text: text.slice(0, 2000) },
    { ts: 'stop', event: 'Stop', last_assistant_message: text },
  ]);
  const out = fullTrailText(trail, new Map());
  assert.equal(out.length, 1);
  assert.equal(out[0].text, text);
  assert.equal(out[0].captureLimited, false);
});

test('an unavailable captured remainder stays marked, while a repeated reply in another turn survives', () => {
  const text = 'x'.repeat(2000);
  const out = fullTrailText(savedTrail([
    { ts: 'say', event: 'AssistantText', text },
    { ts: 'ask', event: 'UserPromptSubmit', prompt: 'Repeat that.' },
    { ts: 'stop', event: 'Stop', last_assistant_message: text },
  ]), new Map());
  assert.equal(out.length, 3);
  assert.equal(out[0].captureLimited, true);
  assert.equal(out.at(-1).text, text);
});

test('automatic continuations stay dividers and tool result metadata stays on its own event', () => {
  const trail = savedTrail([
    { ts: 'a', event: 'UserPromptSubmit', prompt: '<system-reminder>continue</system-reminder>' },
    { ts: 'b', event: 'PreToolUse', tool_name: 'SendMessage', tool_use_id: 'm1', tool_input: { to: 'writer', summary: 'Review results' } },
    { ts: 'c', event: 'PostToolUse', tool_name: 'SendMessage', tool_use_id: 'm1', tool_response: 'sent' },
  ]);
  assert.deepEqual(trail.map(t => t.kind), ['ask', 'tool']);
  assert.equal(trail[0].text, 'Continuing');
  assert.equal(trail[1].tool_use_id, 'm1');
});

test('chat and panel merge full saved text with arriving trail entries without duplicates', () => {
  const text = '**Complete reply.** ' + 'Every sentence survives. '.repeat(50);
  const events = [
    { ts: 'a', event: 'UserPromptSubmit', prompt: 'The first saved ask' },
    { ts: 'b', event: 'AssistantText', text },
  ];
  const trail = [
    { ts: 'b', kind: 'say', text: text.slice(0, 500) },
    { ts: 'c', kind: 'ask', text: 'A new arriving ask' },
  ];
  const out = completeTrail(trail, events, new Map());
  assert.deepEqual(out.map(entry => entry.text), ['The first saved ask', text, 'A new arriving ask']);
});

test('dispatch label never shows a raw tool id', () => {
  assert.equal(dispatchTask([undefined, '', 'toolu_01TpXyz']), 'Worker task');
  assert.equal(dispatchTask(['', 'Fix the header'], 'ignored'), 'Fix the header');
  assert.equal(dispatchTask(['toolu_01Tp', 'Agent'], 'Reason: speed\nAudit the sidebar'), 'Audit the sidebar');
});

test('a Stop message stamped before the tailer copy of the same reply shows once', () => {
  const trail = [
    { ts: 't1', kind: 'ask', text: 'can you remove the watermark?' },
    { ts: 't2', kind: 'message', text: 'I changed the setting.' },
    { ts: 't3', kind: 'say', text: 'I changed the setting.' },
    { ts: 't4', kind: 'ask', text: 'next' },
    { ts: 't5', kind: 'message', text: 'I changed the setting.' },
  ];
  const out = fullTrailText(trail, new Map());
  assert.deepEqual(out.map(t => `${t.ts}:${t.kind}`), ['t1:ask', 't3:say', 't4:ask', 't5:message']);
});

test('a tailer copy that lands turns after its Stop entry shows once, at the Stop entry', () => {
  const trail = [
    { ts: 't1', kind: 'ask', text: '<task-notification>a</task-notification>' },
    { ts: 't2', kind: 'message', text: 'The server is up but slow.' },
    { ts: 't3', kind: 'ask', text: '<task-notification>b</task-notification>' },
    { ts: 't4', kind: 'message', text: '3 of 12 reported.' },
    { ts: 't5', kind: 'say', text: 'The server stopped answering. Checking.' },
    { ts: 't6', kind: 'say', text: 'The server is up but slow.' },
    { ts: 't7', kind: 'say', text: '3 of 12 reported.' },
  ];
  assert.deepEqual(fullTrailText(trail, new Map()).map(t => t.ts), ['t1', 't2', 't3', 't5', 't7']);
});

test('a prompt that starts with < is kept; only injected command and reminder tags read as Continuing', () => {
  const ask = (prompt) => savedTrail([{ ts: 't', event: 'UserPromptSubmit', prompt }])[0].text;
  assert.equal(ask('<div> is not centered, fix the CSS'), '<div> is not centered, fix the CSS');
  assert.equal(ask('<command-name>/clear</command-name>'), 'Continuing');
  assert.equal(ask('  <local-command-stdout>ok</local-command-stdout>'), 'Continuing');
  assert.equal(ask('<system-reminder>x</system-reminder>'), 'Continuing');
});
