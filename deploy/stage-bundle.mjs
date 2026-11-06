// Copies server/, shared/ and web/src/ (server imports from it) into build/ for the desktop bundle, without tests or fixtures.
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const skip = /\.test\.mjs$|[\\/]fixtures([\\/]|$)/;
for (const dir of ['server', 'shared', 'web/src']) {
  const out = path.join(root, 'build', dir);
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(path.join(root, dir), out, { recursive: true, filter: (src) => !skip.test(path.relative(root, src)) });
}
