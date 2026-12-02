import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { fileHref, safeHref } from './safeHref.ts'; export { linearComment } from './connectors/linearComment.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'node',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(process.cwd() + '/'); globalThis.window = { location: { href: 'http://127.0.0.1:8790/' } };" },
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { fileHref, safeHref, linearComment } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('a bare path with ? or # keeps them as path characters', () => {
  assert.equal(fileHref('/Users/me/Notes/why?.md'), 'file:///Users/me/Notes/why%3F.md');
  assert.equal(fileHref('/Users/me/Notes/#1.md'), 'file:///Users/me/Notes/%231.md');
});

test('a bare local path in a chat link opens as a file, never as a page on the Canopy server', () => {
  assert.equal(fileHref('/Users/me/Work/Vault/Note one.md'), 'file:///Users/me/Work/Vault/Note%20one.md');
  assert.equal(fileHref('C:\\work\\report.pdf'), 'file:///C:/work/report.pdf');
  assert.equal(fileHref('file:///tmp/a.txt'), 'file:///tmp/a.txt');
  assert.equal(fileHref('//share/x'), undefined);
  assert.equal(fileHref('https://example.com/a'), undefined);
  assert.equal(safeHref('/Users/me/a.md'), 'http://127.0.0.1:8790/Users/me/a.md');
});

test('the fallback Linear comment is the status shape, read from the last reply', () => {
  const reply = '## Done\n\nMoved **31 CED issues** and read them back.\n\nDetails here.\n\n- Next step: send the owner asks.\n';
  assert.equal(linearComment({ reply, date: new Date(2026, 10, 10, 12) }), 'Status 11/10.\n\nDone:\n- Done\n\nOpen:\n- send the owner asks.');
  assert.equal(linearComment({ reply: undefined, date: new Date(2026, 10, 10, 12) }), 'Status 11/10.\n\nDone:\n- ');
  assert.ok(linearComment({ reply: 'x'.repeat(400), date: new Date() }).split('\n')[3].length <= 290);
  assert.doesNotMatch(linearComment({ reply: 'a', date: new Date() }), /TL;DR|Grounding/);
});
