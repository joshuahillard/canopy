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

test('the Linear comment is the template, with the TL;DR and next action read from the reply', () => {
  const reply = '## Done\n\nMoved **31 CED issues** and read them back.\n\nDetails here.\n\n- Next step: send the owner asks.\n';
  assert.equal(linearComment({ reply, title: 'CED cleanup', date: new Date('2026-11-10T17:00:00Z') }),
    'TL;DR: Done\nStatus: \nNext action: send the owner asks.\nGrounding: Canopy chat "CED cleanup", 2026-11-10');
  const noReply = linearComment({ reply: undefined, title: '', date: new Date('2026-11-10T17:00:00Z') });
  assert.equal(noReply, 'TL;DR: \nStatus: \nNext action: \nGrounding: Canopy chat "untitled", 2026-11-10');
  assert.ok(linearComment({ reply: 'x'.repeat(400), title: 't', date: new Date() }).split('\n')[0].length <= 290);
});
