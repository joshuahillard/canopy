import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

await fs.mkdir('dist', { recursive: true });
execFileSync(process.execPath, ['node_modules/@tailwindcss/cli/dist/index.mjs', '-i', 'tailwind.css', '-o', 'dist/app.css', '--minify'], { stdio: 'inherit' });
// Windows is case-insensitive: './insights' (logic) collides with Insights.tsx (page). Resolve it to the .ts file.
const insightsLogic = { name: 'insights-logic', setup(b) {
  b.onResolve({ filter: /^\.\/insights$/ }, (a) => ({ path: path.resolve(a.resolveDir, 'insights.ts') }));
} };
await build({
  plugins: [insightsLogic],
  entryPoints: ['src/main.tsx'], outfile: 'dist/app.js', bundle: true, format: 'iife',
  platform: 'browser', target: 'es2022', minify: true, logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
});
await fs.copyFile('src/index.html', 'dist/index.html');
await fs.mkdir('dist/fonts', { recursive: true });
for (const f of ['inter-tight', 'inter', 'jetbrains-mono']) {
  await fs.copyFile(`node_modules/@fontsource-variable/${f}/files/${f}-latin-wght-normal.woff2`, `dist/fonts/${f}.woff2`);
}
console.log('Built web/dist');
