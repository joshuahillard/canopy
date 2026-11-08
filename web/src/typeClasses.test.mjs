import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = dirname(fileURLToPath(import.meta.url));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.tsx')) out.push(p);
  }
  return out;
}

const rel = (p) => relative(SRC, p).split(sep).join('/');
const files = walk(SRC).map((p) => ({ rel: rel(p), text: readFileSync(p, 'utf8') }));

// Owned by the settings lane (fix/bugbash-settings); remove from this list when it merges.
const SETTINGS_LANE = new Set(['Settings.tsx', 'settings/Phone.tsx', 'settings/Connections.tsx']);
// Owned by the shell lane; remove from this list when it merges.
const SHELL_LANE = new Set(['projects/ProjectRow.tsx']);

test('length vars in Tailwind text-[] carry the length: hint', () => {
  const re = /text-\[var\(--(fs-[a-z-]+|text-(body|bubble|tool|meta))\)\]/;
  const bad = [];
  for (const f of files) {
    if (SETTINGS_LANE.has(f.rel)) continue;
    f.text.split('\n').forEach((line, i) => {
      if (re.test(line)) bad.push(`${f.rel}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, [], `use text-[length:var(...)]:\n${bad.join('\n')}`);
});

test('menu item labels use the primary text color', () => {
  const bad = [];
  for (const f of files) {
    if (SHELL_LANE.has(f.rel)) continue;
    f.text.split('\n').forEach((line, i) => {
      for (const m of line.matchAll(/itemCls\s*=\s*(['"`])((?:(?!\1).)*)\1/g)) {
        if (m[2].split(/\s+/).some((t) => t === 'text-text-2' || t === 'text-text-3')) bad.push(`${f.rel}:${i + 1}`);
      }
    });
  }
  assert.deepEqual(bad, [], `itemCls must use text-text-1:\n${bad.join('\n')}`);
});

test('Settings tabs and checkbox labels use the primary text color', () => {
  const css = readFileSync(join(SRC, 'settings', 'settings.css'), 'utf8');
  for (const sel of ['.st-tab', '.ab-done']) {
    const m = css.match(new RegExp(sel.replace('.', '\\.') + '\\s*\\{([^}]*)\\}'));
    assert.ok(m, `${sel} rule missing`);
    assert.match(m[1], /color:\s*var\(--text-primary\)/, `${sel} must use var(--text-primary)`);
  }
});
