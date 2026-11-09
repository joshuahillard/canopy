// Stands in for the Claude CLI in stream-json mode. Ignores CLI arguments.
import fs from 'node:fs';
import readline from 'node:readline';

const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const sid = 'fake-' + Math.random().toString(36).slice(2, 10);
let inited = false;

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.type !== 'user') return;
  if (!inited) { inited = true; out({ type: 'system', subtype: 'init', session_id: sid }); }
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'creds:' + (process.env.FAKE_AGENT_KEY ? 'true' : 'false') + ' cwd:' + process.cwd() + ' readme:' + fs.existsSync('README') }] } });
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu_1', name: 'Bash', input: { command: 'echo hi' } }] } });
  out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: 'hi' }] } });
  out({ type: 'result', subtype: 'success', result: 'done', session_id: sid });
});
