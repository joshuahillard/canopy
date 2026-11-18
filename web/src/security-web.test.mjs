import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.window = { location: { href: 'http://localhost:8790/' } };
const { safeHref } = await import('./safeHref.ts');

const root = fileURLToPath(new URL('.', import.meta.url));
const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const rel = (p) => relative(root, p).split(sep).join('/');
const src = walk(root).filter((p) => /\.(ts|tsx)$/.test(p) && !/\.test\./.test(p));
const tsx = src.filter((p) => p.endsWith('.tsx'));
const read = (p) => readFileSync(p, 'utf8');

test('safeHref blocks script-capable schemes', () => {
  for (const h of ['javascript:alert(1)', 'JaVaScRiPt:x', '  javascript:x', 'java\tscript:x', 'java\nscript:x', 'data:text/html,x', 'vbscript:x', 'obsidian://other', 'file:///c:/x', 'blob:http://a/b']) {
    assert.equal(safeHref(h), undefined, h);
  }
});
test('safeHref gives nothing for an empty link instead of the page itself', () => {
  for (const h of ['', '  ']) assert.equal(safeHref(h), undefined);
});

test('safeHref allows web, mail and obsidian open', () => {
  for (const h of ['https://a.b', 'http://a.b/x', 'mailto:a@b', 'obsidian://open?x=1']) {
    assert.ok(safeHref(h), h);
  }
});

test('markdown renders html tokens and images as text', () => {
  const m = read(join(root, 'markdown.tsx'));
  assert.match(m, /case 'html': return <StreamingText[^\n]*text=\{token\.raw\}/);
  assert.match(m, /case 'image': return <span key=\{key\}>\{token\.text\}<\/span>/);
  assert.ok(!m.includes('dangerouslySetInnerHTML'));
  assert.ok(!m.includes('innerHTML = ') || m.includes(".replace(/</g, '&lt;')"));
  assert.match(m, /from '\.\/safeHref'/);
});

test('dangerouslySetInnerHTML only in allowlisted files', () => {
  const allow = new Set(['logos.tsx', 'components/ui/chart.tsx', 'mascot/Duck.tsx']);
  const hits = tsx.filter((p) => read(p).includes('dangerouslySetInnerHTML')).map(rel);
  for (const h of hits) assert.ok(allow.has(h), `unreviewed dangerouslySetInnerHTML in ${h}`);
});
test('mascot/Duck.tsx sets innerHTML only from the bundled magpie art', () => {
  const d = read(join(root, 'mascot', 'Duck.tsx'));
  assert.equal(d.split('dangerouslySetInnerHTML').length - 1, 1);
  assert.match(d, /const art = bird === 'magpie' \? MAGPIE : null;/);
  assert.match(d, /dangerouslySetInnerHTML=\{\{ __html: art\.replaceAll\('\{id\}', id\) \}\}/);
  assert.match(d, /import \{ MAGPIE \} from '\.\/magpie';/);
});
test('chart.tsx has no importers (its CSS cannot receive server data)', () => {
  const users = src.filter((p) => rel(p) !== 'components/ui/chart.tsx' && /ui\/chart['"]|\.\/chart['"]/.test(read(p)));
  assert.deepEqual(users.map(rel), []);
});

test('target=_blank links carry noopener or noreferrer', () => {
  let n = 0;
  for (const p of tsx) {
    const s = read(p);
    for (const m of s.matchAll(/target=(?:"_blank"|\{'_blank'\})|target: '_blank'/g)) {
      n++;
      const ctx = s.slice(m.index - 200, m.index + 250);
      assert.match(ctx, /rel(=|: )\{?["']?[^"'}]*no(opener|referrer)/, `${rel(p)} near ${m.index}`);
    }
  }
  assert.ok(n >= 4);
});
test('window.open passes noopener', () => {
  for (const p of src) {
    for (const m of read(p).matchAll(/window\.open\(([^;]*)\)/g)) {
      assert.match(m[1], /noopener/, `${rel(p)}: ${m[0]}`);
    }
  }
});

test('no token, secret or password key written to web storage', () => {
  let n = 0;
  for (const p of src) {
    const s = read(p);
    for (const m of s.matchAll(/(?:local|session)Storage\.setItem\(\s*([^,)]+)/g)) {
      n++;
      const arg = m[1].trim();
      assert.ok(!/token|secret|password/i.test(arg), `${rel(p)}: ${arg}`);
      if (/^[A-Z_]+$/.test(arg)) {
        const def = s.match(new RegExp(`const ${arg}\s*=\s*['"\`]([^'"\`]+)`));
        if (def) assert.ok(!/token|secret|password/i.test(def[1]), `${rel(p)}: ${def[1]}`);
      }
    }
  }
  assert.ok(n > 0);
});

test('file links are opened by the server, never followed by the page', async () => {
  const { fileHref } = await import('./safeHref.ts');
  assert.ok(fileHref('file:///C:/Users/joshb/a%20b/c.png'));
  for (const h of ['file://evil.example/share/x', 'https://a.b', 'javascript:x']) assert.equal(fileHref(h), undefined, h);
  const m = read(join(root, 'markdown.tsx'));
  assert.match(m, /if \(file\) return <a [^\n]*onClick=\{\(e\) => \{ e\.preventDefault\(\); [^\n]*openFileLink\(file\)/);
});

test('a malformed file link shows as written instead of breaking the chat', async () => {
  const { fileTitle } = await import('./safeHref.ts');
  assert.equal(fileTitle('file:///C:/a%20b/c.png'), 'C:/a b/c.png');
  assert.equal(fileTitle('file:///C:/a%zz.png'), 'C:/a%zz.png');
});
