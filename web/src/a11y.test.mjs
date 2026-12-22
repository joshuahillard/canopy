import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = join(SRC, '..');
const NON_INTERACTIVE = new Set(['div', 'span', 'li', 'ul', 'tr', 'td', 'p', 'section', 'article', 'header', 'footer', 'g', 'rect', 'circle', 'path', 'text', 'svg', 'img', 'label']);
const NATIVE_INTERACTIVE = new Set(['button', 'a', 'input', 'select', 'textarea', 'summary']);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.tsx')) out.push(p);
  }
  return out;
}

// Parses a JSX opening tag starting at text[start] === '<'.
// names: attribute names at brace depth 0. vals: raw text of {...} attribute values.
function parseTag(text, start) {
  const head = /^<([A-Za-z][\w.:-]*)/.exec(text.slice(start, start + 200));
  if (!head) return null;
  const name = head[1];
  let i = start + head[0].length;
  let depth = 0;
  let quote = null;
  let top = '';
  let blockStart = -1;
  let blockAttr = null;
  const vals = {};
  for (; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === String.fromCharCode(92)) { i++; continue; }
      if (c === quote) quote = null;
      top += ' ';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; top += ' '; continue; }
    if (c === '{') {
      if (depth === 0) {
        const m = /([\w:-]+)\s*=\s*$/.exec(top);
        blockAttr = m ? m[1] : null;
        blockStart = i + 1;
      }
      depth++;
      top += ' ';
      continue;
    }
    if (c === '}' && depth > 0) {
      depth--;
      if (depth === 0 && blockAttr) vals[blockAttr] = text.slice(blockStart, i);
      top += ' ';
      continue;
    }
    if (depth > 0) { top += ' '; continue; }
    if (c === '>') {
      return { name, start, end: i + 1, selfClosing: text[i - 1] === '/', names: new Set(top.match(/[\w:-]+/g) ?? []), vals };
    }
    top += c;
  }
  return null;
}

function tagsIn(text) {
  const tags = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '<' && /[A-Za-z]/.test(text[i + 1] ?? '')) {
      const t = parseTag(text, i);
      if (t) tags.push(t);
    }
  }
  return tags;
}

function isScrim(v) {
  if (v === undefined) return false;
  const rest = v
    .replace(/\(\s*\w*\s*\)\s*=>|\b\w+\s*=>/g, '')
    .replace(/\b\w+\.(stopPropagation|preventDefault)\(\)/g, '')
    .replace(/[\s{};]/g, '');
  return rest === '';
}

const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;
const relFile = (f) => relative(WEB_ROOT, f).split(sep).join("/");
const tsxFiles = walk(SRC);

test('no click handlers on non-interactive elements', () => {
  const violations = [];
  for (const file of tsxFiles) {
    const text = readFileSync(file, 'utf8');
    for (const t of tagsIn(text)) {
      if (!/^[a-z]/.test(t.name) || t.names.has('aria-hidden')) continue;
      const onClick = t.names.has('onClick');
      const mouseDown = t.names.has('onMouseDown') && !isScrim(t.vals.onMouseDown);
      const where = `${relFile(file)}:${lineOf(text, t.start)} <${t.name}>`;
      if (NON_INTERACTIVE.has(t.name) && (onClick || mouseDown) && !t.names.has('role')) {
        violations.push(`${where} ${onClick ? 'onClick' : 'onMouseDown'} without role`);
      }
      // role="option" is keyboard-driven from its combobox input via aria-activedescendant.
      if (onClick && t.names.has('role') && !/role="option"/.test(text.slice(t.start, t.end)) && !t.names.has('onKeyDown') && !t.names.has('tabIndex') && !NATIVE_INTERACTIVE.has(t.name)) {
        violations.push(`${where} onClick with role but no onKeyDown or tabIndex`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test('icon buttons have labels', () => {
  const violations = [];
  for (const file of tsxFiles) {
    const text = readFileSync(file, 'utf8');
    for (const t of tagsIn(text)) {
      if (t.name !== 'button' || t.selfClosing) continue;
      const close = text.indexOf('</button>', t.end);
      if (close < 0) continue;
      const body = text.slice(t.end, close);
      if (body.trim() === '') continue;
      const lead = t.end + (body.length - body.trimStart().length);
      if (text[lead] !== '<') continue;
      const icon = parseTag(text, lead);
      if (!icon || !/^[A-Z]/.test(icon.name) || !icon.selfClosing) continue;
      if (text.slice(icon.end, close).trim() !== '') continue;
      if (t.names.has('aria-label') || t.names.has('title')) continue;
      violations.push(`${relFile(file)}:${lineOf(text, t.start)} <button> icon-only <${icon.name} /> without aria-label or title`);
    }
  }
  assert.deepEqual(violations, []);
});

test('skip link and lang', () => {
  const html = readFileSync(join(SRC, 'index.html'), 'utf8');
  assert.match(html, /<html\s+lang=/);
  assert.match(html, /<a\b[^>]*href="#main"/);
});

test('sr-only and reduced motion', () => {
  const css = ['ui/tokens.css', 'ui/shell.css'].map((f) => readFileSync(join(SRC, f), 'utf8')).join('\n');
  assert.match(css, /\.sr-only\s*\{/);
  assert.match(css, /prefers-reduced-motion/);
});

test('text-3 contrast on #111113 is at least 4.5', () => {
  const tokens = readFileSync(join(SRC, 'ui/tokens.css'), 'utf8');
  const roots = [...tokens.matchAll(/:root\s*\{([^}]*)\}/g)].map((m) => m[1]);
  const block = roots.find((b) => /--text-3\s*:/.test(b));
  assert.ok(block, 'no :root block defines --text-3');
  const hex = /--text-3\s*:\s*(#[0-9a-fA-F]{3,6})\b/.exec(block);
  assert.ok(hex, '--text-3 is not a hex color');
  const luminance = (color) => {
    const h = color.slice(1);
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const [r, g, b] = [0, 2, 4].map((i) => {
      const v = parseInt(full.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const a = luminance(hex[1]);
  const b = luminance('#111113');
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  assert.ok(ratio >= 4.5, `--text-3 ${hex[1]} contrast ${ratio.toFixed(2)} is below 4.5`);
});

test('skip link precedes the app root so it is the first Tab stop', () => {
  const html = readFileSync(join(SRC, 'index.html'), 'utf8');
  assert.ok(html.indexOf('class="skip-link"') > 0 && html.indexOf('class="skip-link"') < html.indexOf('id="root"'));
});

test('keyboard help list is a focusable labelled scroll region', () => {
  const src = readFileSync(join(SRC, 'qol/Keyboard.tsx'), 'utf8');
  assert.match(src, /tabIndex=\{0\} role="region" aria-label="Keyboard shortcut list"/);
});

test('resize splitters sit inside a labelled region', () => {
  const src = readFileSync(join(SRC, 'main.tsx'), 'utf8');
  assert.match(src, /role="region" aria-label="Resize handles"[^>]*>\s*\{geom\.showNavSplitter/);
});

test('label-in-name: New chat section is named by its visible heading; permissions label starts with visible text', () => {
  const src = readFileSync(join(SRC, 'NewSession.tsx'), 'utf8');
  assert.match(src, /<section aria-labelledby="new-chat-heading"/);
  assert.match(src, /<h1 id="new-chat-heading"/);
  assert.match(src, /<Menu label=\{`\$\{pm\?\.label \?\? 'Default permissions'\}, permissions`\}/);
});

test('StatusBadge font size is not a raw px under the 11.5px floor', () => {
  const src = readFileSync(join(SRC, 'StatusBadge.tsx'), 'utf8');
  const tokens = readFileSync(join(SRC, 'tokens.css'), 'utf8');
  const px = (name) => Number(tokens.match(new RegExp(`--${name}:\\s*([\\d.]+)px`))?.[1]);
  const sizes = [...src.matchAll(/fontSize:\s*([^,\n]+)/g)].flatMap((m) => m[1].match(/var\(--[a-z-]+\)|\d+(?:\.\d+)?/g) ?? []);
  assert.ok(sizes.length > 0);
  assert.ok(px('fs-floor') >= 11.5, 'token floor');
  for (const s of sizes) {
    const v = s.startsWith('var(') ? px(s.slice(6, -1)) : Number(s);
    assert.ok(v >= 11.5, `fontSize ${s} resolves to ${v}`);
  }
  assert.match(src, /var\(--fs-floor\)/);
});

test('animated shell, qol and sidebar css honor prefers-reduced-motion', () => {
  const block = (f) => readFileSync(join(SRC, f), 'utf8').split('@media (prefers-reduced-motion: reduce)').slice(1).join('\n');
  const qol = block('qol/qol.css');
  for (const s of ['.aw-toast', '.aw-reconnect', '.aw-tour', '.aw-findbar', '.aw-away', '.aw-bulkbar', '.aw-jump-flash', '.aw-tour-ring']) assert.ok(qol.includes(s), s);
  assert.doesNotMatch(readFileSync(join(SRC, 'sidebar.css'), 'utf8'), /\.aw-nav-chev|\.aw-nav-nest|\.aw-nav-profile/);
  const shell = block('ui/shell.css');
  for (const s of ['.aw-tab::before', '.aw-splitter::after', '.aw-tb-btn', '.ph-bar-btn', 'details summary svg']) assert.ok(shell.includes(s), s);
});

test('each reduced-motion block comes after every rule it overrides', () => {
  for (const f of ['qol/qol.css', 'ui/shell.css']) {
    const css = readFileSync(join(SRC, f), 'utf8');
    const at = css.lastIndexOf('@media (prefers-reduced-motion: reduce)');
    let depth = 0, end = at;
    for (; end < css.length; end++) { if (css[end] === '{') depth++; else if (css[end] === '}' && --depth === 0) break; }
    assert.doesNotMatch(css.slice(end + 1), /\b(transition|animation)\s*:/, `${f} animates after its reduced-motion block`);
  }
});

test('Explorer guards double submit and clears the error after a successful load', () => {
  const src = readFileSync(join(SRC, 'Explorer.tsx'), 'utf8');
  assert.match(src, /pending\) return;\s*setPending\(true\);[\s\S]*finally \{ setPending\(false\); \}/);
  assert.match(src, /setEntries\(r\); setListError\(''\)/);
});

test('ProjectFiles fetch handles rejection', () => {
  const src = readFileSync(join(SRC, 'projects/ProjectPage.tsx'), 'utf8');
  assert.match(src, /api\/files\?cwd=[^\n]*\.catch\(\(\) => \{ if \(live\) \{ setFiles\(null\); setFailed\(true\); \}/);
});

test('sidebar project, folder and Settings rows and the project menu use primary text (C-8)', () => {
  const side = readFileSync(join(SRC, 'Sidebar.tsx'), 'utf8');
  assert.doesNotMatch(side, /\$\{navCls\} text-text-2/);
  assert.doesNotMatch(side, /aw-proj-btn has-chev \$\{sel \? 'bg-\[var\(--raised\)\] text-text' : 'text-text-2'\}/);
  assert.doesNotMatch(side, /title="Settings"[^\n]*text-text-2/);
  assert.doesNotMatch(readFileSync(join(SRC, 'projects/ProjectRow.tsx'), 'utf8'), /const itemCls = [^\n]*text-text-2/);
});
