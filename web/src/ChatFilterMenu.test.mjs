import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { filterCount, NO_FILTER } from './ChatFilterMenu.tsx';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { filterCount, NO_FILTER } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('filterCount includes stages, tags and non-default show', () => {
  assert.equal(filterCount(NO_FILTER), 0);
  assert.equal(filterCount({ ...NO_FILTER, stages: ['working', 'idle'] }), 2);
  assert.equal(filterCount({ ...NO_FILTER, tags: ['api'] }), 1);
  assert.equal(filterCount({ ...NO_FILTER, show: 'both', tags: ['a', 'b'], stages: ['ended'] }), 4);
});
