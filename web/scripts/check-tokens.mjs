// Fails on raw font-size px, hex colors and px margin/padding/gap in web/src css, tsx and CSS-in-TS files (*Css.ts, *Styles.ts)
// that are not in check-tokens.allow.json.
// Usage: node scripts/check-tokens.mjs [--update] (--update rewrites the baseline).
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const src = join(root, 'src');
const allowFile = join(root, 'scripts', 'check-tokens.allow.json');
const skip = (rel) => /(^|\/)(themes|mascot|node_modules)\//.test(rel) || rel === 'tokens.css' || rel === 'ui/tokens.css' || /\.test\.mjs$/.test(rel) || /(logos|Charts|CanopyMark|LeafBreeze|LeafDrift)\.tsx$/.test(rel);
const rules = [
  ['font-size', /font-size:\s*[\d.]+px|text-\[[\d.]+px\]/g],
  ['hex', /#[0-9a-fA-F]{3,8}\b(?![\w-])/g],
  ['spacing', /(?:margin|padding|gap)(?:-[a-z]+)?:\s*[^;}]*\b[\d.]+px|\b(?:p|px|py|m|mx|my|gap)-\[[\d.]+px\]/g],
];
function* walk(d) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.(css|tsx)$|(Css|Styles)\.ts$/.test(e.name)) yield p;
  }
}
const hits = [];
for (const f of walk(src)) {
  const rel = relative(src, f).split(sep).join('/');
  if (skip(rel)) continue;
  readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    if (/^\s*(\/\/|\/\*|\*)/.test(line) || /<svg|<path|viewBox/.test(line)) return;
    for (const [kind, re] of rules) for (const m of line.matchAll(re)) hits.push({ key: `${rel}|${kind}|${m[0].trim()}`, at: `${rel}:${i + 1}`, kind, text: m[0].trim() });
  });
}
const count = (list) => list.reduce((m, h) => ((m[h.key] = (m[h.key] || 0) + 1), m), {});
const now = count(hits);
if (process.argv.includes('--update')) {
  writeFileSync(allowFile, JSON.stringify(now, null, 1) + '\n');
  console.log(`baseline written: ${Object.keys(now).length} keys, ${hits.length} hits`);
  process.exit(0);
}
const allow = existsSync(allowFile) ? JSON.parse(readFileSync(allowFile, 'utf8')) : {};
const seen = {};
const bad = hits.filter((h) => (seen[h.key] = (seen[h.key] || 0) + 1) > (allow[h.key] || 0));
for (const h of bad) console.log(`${h.at}  raw ${h.kind}: ${h.text}  (use a token from src/tokens.css)`);
console.log(bad.length ? `check:tokens FAILED, ${bad.length} new raw value(s)` : `check:tokens ok (${hits.length} baseline hits)`);
process.exit(bad.length ? 1 : 0);
