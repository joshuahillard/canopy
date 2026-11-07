import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const EMAIL = 'josh.hillard@example.com';
const { outputFiles } = await build({
  stdin: {
    contents: `
      import { renderToStaticMarkup } from 'react-dom/server';
      import { ProviderAccountSubtitle } from './ProviderAccountSubtitle.tsx';
      export const render = (mask) => renderToStaticMarkup(
        <ProviderAccountSubtitle mask={mask} ok email="${EMAIL}" status="Signed in as ${EMAIL}" />);`,
    resolveDir: import.meta.dirname, loader: 'tsx',
  },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', logLevel: 'silent',
  banner: { js: `import { createRequire } from 'node:module'; const require = createRequire(${JSON.stringify(import.meta.url)});` },
  define: { 'process.env.NODE_ENV': '"production"' },
  nodePaths: [new URL('../../../node_modules', import.meta.url).pathname],
});
const { render } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);

test('mask on keeps the raw email out of the status line and the email button', () => {
  const html = render(true);
  assert.ok(!html.includes(EMAIL), html);
  assert.match(html, /Show account email/);
});

test('mask off shows the email', () => {
  const html = render(false);
  assert.ok(html.includes(`Signed in as ${EMAIL}`));
  assert.ok(html.includes(`>${EMAIL}</button>`));
});
