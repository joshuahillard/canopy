// Builds whisper-cli for Breeze into build/whisper/: Vulkan on Windows, Metal on macOS. CI and local builds both run this.
// Windows needs the Vulkan SDK (VULKAN_SDK set) and Visual Studio C++; macOS needs Xcode command line tools.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const WHISPER_REF = 'v1.9.5';
const root = path.join(import.meta.dirname, '..');
const src = path.join(root, 'build', 'whisper-src');
const out = path.join(root, 'build', 'whisper');
const win = process.platform === 'win32';
const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });

// A checkout of another version (WHISPER_REF changed) is replaced, not rebuilt under the new name.
const tag = () => { try { return execFileSync('git', ['describe', '--tags', '--exact-match'], { cwd: src, encoding: 'utf8' }).trim(); } catch { return null; } };
if (!fs.existsSync(path.join(src, '.git')) || tag() !== WHISPER_REF) {
  fs.rmSync(src, { recursive: true, force: true });
  run('git', ['clone', '--quiet', '--depth', '1', '--branch', WHISPER_REF, 'https://github.com/ggml-org/whisper.cpp', src]);
}
if (win && !process.env.VULKAN_SDK) throw new Error('VULKAN_SDK is not set; install the Vulkan SDK first');

// Static libraries and a static C runtime so whisper-cli is one file with no DLLs to ship beside it.
const flags = ['-DBUILD_SHARED_LIBS=OFF', '-DWHISPER_BUILD_TESTS=OFF', '-DWHISPER_BUILD_SERVER=OFF', '-DGGML_OPENMP=OFF', '-DCMAKE_BUILD_TYPE=Release',
  ...(win ? ['-DGGML_VULKAN=ON', '-DCMAKE_POLICY_DEFAULT_CMP0091=NEW', '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded'] : ['-DGGML_METAL=ON', '-DGGML_METAL_EMBED_LIBRARY=ON'])];
run('cmake', ['-B', 'build', ...flags], src);
run('cmake', ['--build', 'build', '--config', 'Release', '--target', 'whisper-cli', '-j', '8'], src);

const exe = win ? 'whisper-cli.exe' : 'whisper-cli';
const built = [path.join(src, 'build', 'bin', 'Release', exe), path.join(src, 'build', 'bin', exe)].find((f) => fs.existsSync(f));
if (!built) throw new Error(`${exe} was not built`);
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(built, path.join(out, exe));
fs.copyFileSync(path.join(src, 'LICENSE'), path.join(out, 'LICENSE-whisper.cpp.txt'));
console.log(`whisper-cli ${WHISPER_REF} -> ${path.join(out, exe)}`);
