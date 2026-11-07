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
// Breeze's whisper-cli is built by deploy/build-whisper.mjs; the folder must exist for the bundle even when it was not built.
fs.mkdirSync(path.join(root, 'build', 'whisper'), { recursive: true });
// The server reports this version on /healthz so the app can restart a server left over from an older release.
const version = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8')).version;
fs.writeFileSync(path.join(root, 'build', 'server', 'version.json'), JSON.stringify({ version }));
