import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export { ago } from './sidebarRows.tsx';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { ago } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test('Yesterday is right on the day after the clocks change', () => {
  const tz = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    // US clocks fell back on 2026-11-01, so that day had 25 hours.
    assert.equal(ago(new Date(2026, 10, 1, 10).getTime(), new Date(2026, 10, 2, 12).getTime()), 'Yesterday');
    // They sprang forward on 2026-03-08, a 23 hour day.
    assert.equal(ago(new Date(2026, 2, 8, 10).getTime(), new Date(2026, 2, 9, 12).getTime()), 'Yesterday');
    assert.equal(ago(new Date(2026, 9, 30, 10).getTime(), new Date(2026, 10, 2, 12).getTime()), 'Oct 30');
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
});
