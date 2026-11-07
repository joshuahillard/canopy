import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODE_KEYS, REQUIRED_MODE_KEYS, validateTheme, slugOf } from '../shared/theme.mjs';
import { createThemes } from './themes.mjs';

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

// Every theme file in themes/ must validate and install.
for (const f of readdirSync(dir).filter((n) => n.endsWith('.canopy-theme.json'))) {
  test(`theme file ${f} validates and installs`, async () => {
    const { validatePack } = await import('./themePack.mjs');
    const text = readFileSync(path.join(dir, f), 'utf8');
    const { pack, ...colors } = JSON.parse(text);
    const t = validateTheme(colors);
    assert.equal(t.ok, true, t.errors?.join('; '));
    if (pack) { const p = validatePack(pack); assert.equal(p.ok, true, p.errors?.join('; ')); }
    const scratch = mkdtempSync(path.join(tmpdir(), 'themes-ci-'));
    try {
      const themes = createThemes({ dir: scratch, bundled: path.join(scratch, 'none'), account: () => null, lookup: async () => [{ address: '93.184.216.34', family: 4 }], fetch: async () => new Response('IMG', { headers: { 'content-type': 'image/png' } }) });
      const res = { headersSent: false, writeHead() {}, end(b) { this.body = b; } };
      const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ text }))]), { method: 'POST', headers: { host: 'localhost' } });
      await themes.route(req, res, new URL('http://localhost/api/themes/file'));
      const out = JSON.parse(res.body);
      assert.equal(out.error, undefined, out.error);
      assert.deepEqual(out.missing, []);
    } finally { rmSync(scratch, { recursive: true, force: true }); }
  });
}

test('example.canopy-theme.json is a valid theme file with a valid pack', async () => {
  const { validatePack } = await import('./themePack.mjs');
  const { pack, ...colors } = read(path.join(dir, 'example.canopy-theme.json'));
  const t = validateTheme(colors);
  assert.equal(t.ok, true, t.errors?.join('; '));
  const p = validatePack(pack);
  assert.equal(p.ok, true, p.errors?.join('; '));
  assert.equal(slugOf(colors.name).length > 0, true);
});
