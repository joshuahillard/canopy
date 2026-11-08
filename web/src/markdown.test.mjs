import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { markdownToPlainText, renderTokens } from './markdown.tsx'; export { marked } from 'marked'; export { createElement } from 'react'; export { renderToStaticMarkup } from 'react-dom/server';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'node',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(process.cwd() + '/');" },
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { markdownToPlainText, renderTokens, marked, createElement, renderToStaticMarkup } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('copy as plain text keeps literal entities and angle brackets as the chat shows them', () => {
  assert.equal(markdownToPlainText('Use &amp; and &lt;b&gt; and &nbsp; here'), 'Use &amp; and &lt;b&gt; and &nbsp; here');
  assert.equal(markdownToPlainText('**a < b** and `x &amp; y`'), 'a < b and x &amp; y');
});

test('an ordered list that starts at 0 keeps its start', () => {
  assert.match(renderToStaticMarkup(createElement('div', null, renderTokens(marked.lexer('0. a\n1. b'), false))), /<ol start="0">/);
  assert.equal(markdownToPlainText('0. a\n1. b'), '0. a\n1. b');
});
