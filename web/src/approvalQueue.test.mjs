import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { test } from 'node:test';
import assert from 'node:assert/strict';

// node cannot load .tsx, so bundle the component with esbuild into a temp file first.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aq-web-test-'));
const out = path.join(dir, 'ApprovalQueue.mjs');
await build({ stdin: { contents: "export { renderToString } from 'react-dom/server'; export { createElement } from 'react'; export { ApprovalQueue } from './ApprovalQueue';", resolveDir: import.meta.dirname, loader: 'ts' }, outfile: out, bundle: true, format: 'esm', platform: 'node', define: { 'process.env.NODE_ENV': '"test"' }, jsx: 'automatic', logLevel: 'silent', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
const { renderToString, createElement, ApprovalQueue } = await import(pathToFileURL(out).href);

const item = { id: 'a1', source: 'codex', kind: 'slack', title: 'Reply to Sam', body: 'Hi Sam, shipping today.', target: '' };

test('renders nothing when the queue is empty', () => {
  assert.equal(renderToString(createElement(ApprovalQueue, { initial: [] })), '');
});

test('lists title, source, kind, body preview and the three buttons', () => {
  const html = renderToString(createElement(ApprovalQueue, { initial: [item] })).replace(/<!-- -->/g, '');
  for (const text of ['Reply to Sam', 'codex · slack', 'Hi Sam, shipping today.', 'Approve', 'Edit', 'Drop']) assert.ok(html.includes(text), text);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
