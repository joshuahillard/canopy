import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODE_KEYS, REQUIRED_MODE_KEYS, MAX_THEME_BYTES, validateTheme, themeVars, slugOf } from './theme.mjs';

const base = JSON.parse(readFileSync(new URL('../themes/canopy-default/theme.json', import.meta.url), 'utf8'));
const clone = () => structuredClone(base);

test('default theme is valid and copied', () => {
  const r = validateTheme(base);
  assert.equal(r.ok, true, r.errors.join('; '));
  assert.deepEqual(r.theme, base);
  assert.notEqual(r.theme, base);
});

test('required keys', () => {
  assert.equal(REQUIRED_MODE_KEYS.every((k) => MODE_KEYS.includes(k)), true);
  const t = clone(); delete t.dark.bg;
  assert.match(validateTheme(t).errors.join(), /dark\.bg is required/);
  for (const k of ['name', 'dark', 'light']) { const x = clone(); delete x[k]; assert.equal(validateTheme(x).ok, false); }
  assert.equal(validateTheme(null).ok, false);
  assert.equal(validateTheme([]).ok, false);
});

test('unknown and dangerous keys are rejected', () => {
  const muts = [(t) => { t.extra = 1; }, (t) => { t.dark.nope = '#fff'; }, (t) => { t.fonts.serif = 'x'; }, (t) => { t.radius.l = '4px'; }, (t) => { t.mascot.duck = '#fff'; }];
  for (const mut of muts) { const t = clone(); mut(t); assert.equal(validateTheme(t).ok, false); }
  const p = JSON.parse('{"__proto__": {"x": 1}, "name": "a", "dark": {}, "light": {}}');
  assert.equal(validateTheme(p).ok, false);
  const c = clone(); c.dark = JSON.parse('{"constructor": "#fff"}');
  assert.equal(validateTheme(c).ok, false);
});

test('bad values', () => {
  for (const v of ['red', '#12', '#12345', '#gggggg', 'rgb(1,2,3);', 'rgb(var(--x))', 5, null]) {
    const t = clone(); t.dark.bg = v; assert.equal(validateTheme(t).ok, false, String(v));
  }
  const f = clone(); f.fonts.sans = 'a'.repeat(121); assert.equal(validateTheme(f).ok, false);
  const r = clone(); r.radius.s = '6'; assert.equal(validateTheme(r).ok, false);
  r.radius.s = '100px'; assert.equal(validateTheme(r).ok, false);
});

test('every banned token fails in every string field', () => {
  const tokens = ['url(x)', 'expression(1)', ';', '{', '}', '<', '>', '\\', '@import', '/*', 'javascript:', 'URL(x)', 'JavaScript:'];
  const sets = [(t, s) => { t.name = s; }, (t, s) => { t.author = s; }, (t, s) => { t.description = s; }, (t, s) => { t.fonts.sans = s; }, (t, s) => { t.dark.bg = `#fff${s}`; }];
  for (const tok of tokens) for (const set of sets) {
    const t = clone(); set(t, `a${tok}`); assert.equal(validateTheme(t).ok, false, tok);
  }
});

test('string lengths and size', () => {
  const t = clone(); t.name = 'a'.repeat(81); assert.equal(validateTheme(t).ok, false);
  const d = clone(); d.description = 'a'.repeat(301); assert.equal(validateTheme(d).ok, false);
  const big = clone(); big.pad = 'x'.repeat(MAX_THEME_BYTES);
  assert.match(validateTheme(big).errors.join(), /too large/);
});

test('themeVars maps keys and aliases', () => {
  const v = themeVars(base, 'dark');
  assert.equal(v['--bg'], base.dark.bg);
  assert.equal(v['--color-bg'], base.dark.bg);
  assert.equal(v['--accent-fill'], base.dark['accent-fill']);
  assert.equal(v['--color-accent'], base.dark['accent-fill']);
  assert.equal('--color-accent-fill' in v, false);
  assert.equal(v['--focus-ring'], base.dark['focus-ring']);
  assert.equal('--color-focus-ring' in v, false);
  assert.equal(v['--color-panel'], base.dark.raised);
  assert.equal(v['--color-line'], base.dark.border);
  assert.equal(v['--color-ink'], base.dark.text);
  assert.equal(v['--color-dim'], base.dark['text-2']);
  assert.equal(v['--color-faint'], base.dark['text-3']);
  assert.equal(v['--color-amber'], base.dark.waiting);
  assert.equal(v['--font-sans'], base.fonts.sans);
  for (const k of ['--radius-s', '--radius-inner', '--radius-sm']) assert.equal(v[k], '6px');
  for (const k of ['--radius-m', '--radius-panel']) assert.equal(v[k], '12px');
  assert.equal(v['--vine'], base.mascot.vine);
  assert.equal(v['--leaf'], base.mascot.leaf);
  assert.equal(v['--carl'], base.mascot.carl);
  assert.equal(themeVars(base, 'light')['--bg'], base.light.bg);
});

test('slugOf', () => {
  assert.equal(slugOf('Night Pond!'), 'night-pond');
  assert.equal(slugOf('  --A  b--'), 'a-b');
  assert.equal(slugOf('???'), 'theme');
  assert.match(slugOf('x'.repeat(100) + ' y'), /^[a-z0-9-]{1,40}$/);
  assert.equal(slugOf('Canopy Default'), 'canopy-default');
});

test('mascot.bird is duck or magpie and sets no CSS var', () => {
  const t = clone(); t.mascot.bird = 'magpie';
  assert.equal(validateTheme(t).ok, true);
  assert.equal('--bird' in themeVars(t, 'dark'), false);
  for (const v of ['#fff', 'crow', 'Magpie']) { t.mascot.bird = v; assert.equal(validateTheme(t).ok, false, v); }
  const { pack, ...example } = JSON.parse(readFileSync(new URL('../themes/example.canopy-theme.json', import.meta.url), 'utf8'));
  assert.equal(validateTheme(example).theme.mascot.bird, 'magpie');
});
