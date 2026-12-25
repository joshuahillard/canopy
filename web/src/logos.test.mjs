import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./logos.tsx', import.meta.url), 'utf8');
const kinds = src.match(/export type LogoKind = ([^;]+);/)[1].match(/'(\w+)'/g).map((k) => k.slice(1, -1));

test('every LogoKind has an SVG entry', () => {
  assert.ok(kinds.includes('github'));
  for (const k of kinds) assert.match(src, new RegExp(`\n  ${k}: '<path `), k);
});

test('logoFor mappings unchanged', () => {
  for (const line of [
    "if (/grok/.test(id) || engine === 'grok') return 'grok';",
    "if (/^gemini-/.test(id) || engine === 'antigravity') return 'antigravity';",
    String.raw`if (/^(gpt|o\d|codex)/.test(id)) return 'openai';`,
    "if (/composer|cursor/.test(id) || engine === 'cursor') return 'cursor';",
    "if (engine === 'codex') return 'codex';",
    "return 'claude';",
  ]) assert.ok(src.includes(line), line);
});

test('BrandLogo carries the brand-logo class', () => {
  assert.match(src, /brand-logo shrink-0/);
});

test('logoFor maps Gemini ids to the antigravity mark', () => {
  assert.match(src, /if \(\/\^gemini-\/\.test\(id\) \|\| engine === 'antigravity'\) return 'antigravity';/);
  assert.ok(src.indexOf("'antigravity';") < src.indexOf("return 'cursor';"));
  assert.match(src, /antigravity: '<path fill="#3186FF" d="M11\.04 19\.32Q12/);
});
