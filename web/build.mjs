import { build } from 'esbuild';
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

await fs.mkdir('dist', { recursive: true });
execFileSync(process.execPath, ['node_modules/@tailwindcss/cli/dist/index.mjs', '-i', 'tailwind.css', '-o', 'dist/app.css', '--minify'], { stdio: 'inherit' });
await build({
  entryPoints: ['src/main.tsx'], outfile: 'dist/app.js', bundle: true, format: 'iife',
  platform: 'browser', target: 'es2022', minify: true, logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
});
await fs.copyFile('src/index.html', 'dist/index.html');
console.log('Built web/dist');
