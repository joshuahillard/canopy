import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// esbuild writes CSS imported from TS to dist/app.css, which replaces the Tailwind output and leaves the app unstyled.
// Component CSS is loaded through @import in web/tailwind.css instead.
test('no TS or TSX file imports a .css file', () => {
  const root = path.dirname(fileURLToPath(import.meta.url));
  const bad = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && /^\s*import\s+['"][^'"]+\.css['"]/m.test(fs.readFileSync(p, 'utf8'))) bad.push(path.relative(root, p));
    }
  };
  walk(root);
  assert.deepEqual(bad, []);
});
