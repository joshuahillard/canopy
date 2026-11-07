import { build, context } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const watch = process.argv.includes('--watch');
await fs.mkdir('dist', { recursive: true });
// Splitting writes hashed chunks; drop old ones so dist holds one build.
for (const f of await fs.readdir('dist')) if (f.endsWith('.js')) await fs.rm(path.join('dist', f));
const tailwind = ['node_modules/@tailwindcss/cli/dist/index.mjs', '-i', 'tailwind.css', '-o', 'dist/app.css'];
// Windows is case-insensitive: './insights' (logic) collides with Insights.tsx (page). Resolve it to the .ts file.
const insightsLogic = { name: 'insights-logic', setup(b) {
  b.onResolve({ filter: /^\.\/insights$/ }, (a) => ({ path: path.resolve(a.resolveDir, 'insights.ts') }));
} };
const options = {
  plugins: [insightsLogic],
  alias: { '@': path.resolve('src') },
  entryPoints: { app: 'src/main.tsx', live: 'src/live/entry.tsx' }, outdir: 'dist', bundle: true, format: 'esm', splitting: true,
  platform: 'browser', target: 'es2022', minify: true, logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
};
const copyStatic = async () => {
  await fs.copyFile('src/index.html', 'dist/index.html');
  // The iPhone home screen icon for phone access.
  await fs.copyFile('../src-tauri/icons/128x128@2x.png', 'dist/phone-icon.png');
  await fs.mkdir('dist/fonts', { recursive: true });
  for (const f of ['ibm-plex-sans', 'jetbrains-mono']) {
    await fs.copyFile(`node_modules/@fontsource-variable/${f}/files/${f}-latin-wght-normal.woff2`, `dist/fonts/${f}.woff2`);
  }
};
if (watch) {
  await copyStatic();
  const child = spawn(process.execPath, [...tailwind, '--watch'], { stdio: 'inherit' });
  const ctx = await context(options);
  const quit = async () => { child.kill(); await ctx.dispose(); process.exit(0); };
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
  process.on('exit', () => child.kill());
  await ctx.watch();
} else {
  execFileSync(process.execPath, [...tailwind, '--minify'], { stdio: 'inherit' });
  await build(options);
  await copyStatic();
  console.log('Built web/dist');
}
