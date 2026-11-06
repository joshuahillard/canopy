import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toolOutputText } from './toolOutput.ts';

test('Bash output shows stdout and stderr as plain text', () => {
  assert.equal(toolOutputText({ stdout: 'a\nb', stderr: '', interrupted: false }), 'a\nb');
  assert.equal(toolOutputText({ stdout: 'ok', stderr: 'warn' }), 'ok\nwarn');
});

test('a clipped response reads its stdout up to the cut and says it was cut off', () => {
  const full = JSON.stringify({ stdout: '# Title\n"quoted" and \\ slash\n' + 'x'.repeat(50), stderr: '' });
  const out = toolOutputText({ _truncated: true, text: full.slice(0, 60) });
  assert.ok(out.startsWith('# Title\n"quoted" and \\ slash\n'), out);
  assert.ok(out.endsWith('… (cut off)'));
  assert.ok(!out.includes('\\n'));
  assert.ok(!out.includes('\\"'));
});

test('a trail result saved as clipped JSON text reads as its stdout', () => {
  assert.equal(toolOutputText('{"stdout":"line one\\nline two","stderr":""}'), 'line one\nline two');
  assert.equal(toolOutputText('{"stdout":"line one\\nline t'), 'line one\nline t\n… (cut off)');
  assert.equal(toolOutputText('{ plain text in braces }'), '{ plain text in braces }');
  const twice = JSON.stringify(JSON.stringify({ stdout: 'said "hi"\nnext line that runs on' })).slice(1, 40);
  assert.equal(toolOutputText(twice), 'said "hi"\nnext li\n… (cut off)');
  const wrapped = JSON.stringify({ _truncated: true, text: JSON.stringify({ stdout: 'a\nb "c" d e f g h' }).slice(0, 25) }).slice(0, 50);
  assert.equal(toolOutputText(wrapped), 'a\nb \n… (cut off)');
});

test('a clipped WebSearch result reads its query, not raw JSON', () => {
  const clipped = '{"query":"Tauri 2 vs Electron global shortcut tray notifications updater 2026","results":[{"tool_use_id":"srvtoolu_01ArXap56';
  const out = toolOutputText({ _truncated: true, text: clipped });
  assert.ok(out.includes('Tauri 2 vs Electron global shortcut tray notifications updater 2026'), out);
  assert.ok(!out.includes('{"'), out);
  assert.ok(out.endsWith('… (cut off)'));
});

test('a clipped WebSearch result lists each title and url on its own line', () => {
  const clipped = '{"results":[{"title":"Tauri 2 release","url":"https://tauri.app/blog"},{"title":"Electron","url":"https://www.electronjs.org/"},{"title":"Cut';
  assert.equal(toolOutputText({ _truncated: true, text: clipped }),
    'Tauri 2 release https://tauri.app/blog\nElectron https://www.electronjs.org/\nCut\n… (cut off)');
});

test('MCP content blocks and plain objects read as text', () => {
  assert.equal(toolOutputText([{ type: 'text', text: 'one' }, { type: 'text', text: 'two' }]), 'one\ntwo');
  assert.equal(toolOutputText({ matches: ['a'], query: 'q' }), JSON.stringify({ matches: ['a'], query: 'q' }, null, 2));
});

test('a cut that lands right after an escaped backslash keeps the backslash and drops no field', () => {
  const full = JSON.stringify({ stdout: 'C:' + String.fromCharCode(92) + 'repo' + String.fromCharCode(92) + 'x'.repeat(40) });
  const cut = full.slice(0, full.lastIndexOf('repo') + 6);
  assert.equal(toolOutputText({ _truncated: true, text: cut }), 'C:' + String.fromCharCode(92) + 'repo' + String.fromCharCode(92) + '\n… (cut off)');
  assert.equal(toolOutputText({ _truncated: true, text: full.slice(0, full.lastIndexOf('repo') + 5) }), 'C:' + String.fromCharCode(92) + 'repo\n… (cut off)');
});
