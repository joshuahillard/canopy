import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODE_KEYS, REQUIRED_MODE_KEYS, validateTheme, slugOf } from '../shared/theme.mjs';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'themes');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

// Rule: the folder name equals slugOf(theme.name).
for (const e of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
  test(`theme folder ${e.name}`, () => {
    const t = read(path.join(dir, e.name, 'theme.json'));
    const r = validateTheme(t);
    assert.equal(r.ok, true, r.errors.join('; '));
    assert.equal(e.name, slugOf(t.name));
    assert.ok(existsSync(path.join(dir, e.name, 'README.md')), 'README.md');
    assert.ok(existsSync(path.join(dir, e.name, 'preview.png')), 'preview.png');
  });
}

test('theme.schema.json matches the validator', () => {
  const s = read(path.join(dir, 'theme.schema.json'));
  const keys = (o) => Object.keys(o.properties);
  assert.deepEqual(keys(s.$defs.mode), MODE_KEYS);
  assert.deepEqual(s.$defs.mode.required, REQUIRED_MODE_KEYS);
  assert.deepEqual(keys(s), ['schema', 'name', 'author', 'description', 'dark', 'light', 'fonts', 'radius', 'mascot']);
  assert.deepEqual(s.required, ['name', 'dark', 'light']);
  assert.deepEqual(keys(s.properties.fonts), ['sans', 'mono']);
  assert.deepEqual(keys(s.properties.radius), ['s', 'm']);
  assert.deepEqual(keys(s.properties.mascot), ['vine', 'leaf', 'carl', 'bird']);
});

test('example.canopy-theme.json is a valid theme file with a valid pack', async () => {
  const { validatePack } = await import('./themePack.mjs');
  const { pack, ...colors } = read(path.join(dir, 'example.canopy-theme.json'));
  const t = validateTheme(colors);
  assert.equal(t.ok, true, t.errors?.join('; '));
  const p = validatePack(pack);
  assert.equal(p.ok, true, p.errors?.join('; '));
  assert.equal(slugOf(colors.name).length > 0, true);
});
