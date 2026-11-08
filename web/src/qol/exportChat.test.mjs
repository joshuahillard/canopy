import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatMarkdown, chatSummary, fileName } from './exportChat.ts';

const next = (text) => chatMarkdown({ title: 't', host: 'h' }, [
  { kind: 'message', key: '1', text, mine: false },
  { kind: 'message', key: '2', text: 'next', mine: true },
]);

test('a reply cut off inside a ~~~ block is closed with ~~~, so later headings stay outside it', () => {
  const md = next('Here:\n~~~js\nconst a = 1;');
  assert.match(md, /const a = 1;\n~~~\n\n## You/);
});

test('a four-backtick fence is closed with four backticks, and a shorter inner fence does not close it', () => {
  const md = next('````md\n```js\nx\n```');
  assert.match(md, /```\n````\n\n## You/);
});

test('a closed fence gets nothing added', () => {
  const md = next('~~~\na\n~~~');
  assert.match(md, /~~~\na\n~~~\n\n## You/);
});

test('the file name uses the local day, not the UTC day', () => {
  const tz = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    assert.equal(fileName('Fix login', new Date('2026-11-06T02:30:00Z')), '2026-11-05-fix-login.md');
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
});

test('a fence in a reply with Windows line endings is still closed', () => {
  const md = next('Here:\r\n```js\r\nconst a = 1;');
  assert.match(md, /const a = 1;\n```\n\n## You/);
  assert.match(chatMarkdown({ title: 't', host: 'h' }, [{ kind: 'message', key: '1', text: '```\r\na\r\n```', mine: false }]), /a\r\n```\n$/);
});

test('B191: an export missing earlier messages says so', () => {
  assert.match(chatMarkdown({ title: 't', host: 'h', partial: true }, []), /Earlier messages were not loaded/);
  assert.doesNotMatch(chatMarkdown({ title: 't', host: 'h' }, []), /Earlier messages/);
});

test('inline code with backticks uses a longer fence, padded when it starts or ends with a backtick', () => {
  const rows = [
    { kind: 'tools', key: 't', steps: [
      { name: 'Bash', input: { command: 'echo `date` ``x``' }, output: null },
      { name: 'Write', input: { file_path: 'C:/r/`a`.md' }, output: null },
    ] },
  ];
  const md = chatMarkdown({ title: 't', host: 'h' }, rows);
  assert.match(md, /Ran ``` echo `date` ``x`` ```/);
  assert.match(md, /Wrote ``C:\/r\/`a`\.md``/);
  assert.match(chatSummary({ title: 't', host: 'h' }, rows), /Files changed: `` `a`\.md ``/);
});
