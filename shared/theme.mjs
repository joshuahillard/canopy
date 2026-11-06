// Canopy theme contract: pure validation and CSS variable mapping, shared by server and web.

export const MODE_KEYS = ['bg', 'surface', 'surface-2', 'raised', 'hover', 'border', 'border-strong', 'text', 'text-2', 'text-3', 'working', 'waiting', 'done', 'idle', 'stale', 'ended', 'main', 'stream', 'accent-fill', 'accent-text', 'on-accent', 'focus-ring'];
export const REQUIRED_MODE_KEYS = ['bg', 'surface', 'raised', 'hover', 'border', 'text', 'text-2', 'text-3', 'accent-fill', 'accent-text'];
export const MAX_THEME_BYTES = 16384;

const TOP_KEYS = ['schema', 'name', 'author', 'description', 'dark', 'light', 'fonts', 'radius', 'mascot'];
const FONT_KEYS = ['sans', 'mono'];
const RADIUS_KEYS = ['s', 'm'];
const MASCOT_KEYS = ['vine', 'leaf', 'carl', 'bird'];
const BIRDS = ['duck', 'magpie'];
const MAX_LEN = { name: 80, author: 80, description: 300 };

const HEX = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNC = /^(rgb|rgba|hsl|hsla)\([0-9 .%,/]+\)$/i;
const FONT = /^[A-Za-z0-9 ,"-]{1,120}$/;
const RADIUS = /^\d{1,2}px$/;
const BANNED = ['url(', 'expression(', ';', '{', '}', '<', '>', '\\', '@import', '/*', 'javascript:'];
const BAD_KEYS = ['__proto__', 'constructor', 'prototype'];

const isColor = (v) => HEX.test(v) || FUNC.test(v);
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hasBanned = (s) => { const l = s.toLowerCase(); return BANNED.some((b) => l.includes(b)); };

function checkMap(obj, path, allowed, required, test, errors, out) {
  if (!isPlain(obj)) { errors.push(`${path} must be an object`); return; }
  for (const k of Object.keys(obj)) {
    if (BAD_KEYS.includes(k) || !allowed.includes(k)) { errors.push(`${path}.${k} is not a known key`); continue; }
    const v = obj[k];
    if (typeof v !== 'string' || hasBanned(v) || !test(v, k)) errors.push(`${path}.${k} has an invalid value`);
    else out[k] = v;
  }
  for (const k of required) if (!(k in out)) errors.push(`${path}.${k} is required`);
}

/** @param {unknown} obj @returns {{ok: boolean, errors: string[], theme: object|null}} */
export function validateTheme(obj) {
  const errors = [];
  if (!isPlain(obj)) return { ok: false, errors: ['theme must be an object'], theme: null };
  if (new TextEncoder().encode(JSON.stringify(obj)).length > MAX_THEME_BYTES) errors.push('theme is too large');
  const theme = {};
  for (const k of Object.keys(obj)) if (BAD_KEYS.includes(k) || !TOP_KEYS.includes(k)) errors.push(`${k} is not a known key`);
  if ('schema' in obj) { if (obj.schema !== 1) errors.push('schema must be 1'); else theme.schema = 1; }
  for (const k of ['name', 'author', 'description']) {
    if (!(k in obj)) { if (k === 'name') errors.push('name is required'); continue; }
    const v = obj[k];
    if (typeof v !== 'string' || !v.trim() || v.length > MAX_LEN[k] || hasBanned(v)) errors.push(`${k} is invalid`);
    else theme[k] = v;
  }
  for (const m of ['dark', 'light']) {
    if (!(m in obj)) { errors.push(`${m} is required`); continue; }
    theme[m] = {};
    checkMap(obj[m], m, MODE_KEYS, REQUIRED_MODE_KEYS, isColor, errors, theme[m]);
  }
  const optional = [['fonts', FONT_KEYS, (v) => FONT.test(v)], ['radius', RADIUS_KEYS, (v) => RADIUS.test(v)], ['mascot', MASCOT_KEYS, (v, k) => (k === 'bird' ? BIRDS.includes(v) : isColor(v))]];
  for (const [k, keys, test] of optional) {
    if (!(k in obj)) continue;
    theme[k] = {};
    checkMap(obj[k], k, keys, [], test, errors, theme[k]);
  }
  return errors.length ? { ok: false, errors, theme: null } : { ok: true, errors: [], theme };
}

const ALIASES = { raised: ['panel'], border: ['line'], text: ['ink'], 'text-2': ['dim'], 'text-3': ['faint'], waiting: ['amber'] };

/** @param {object} theme a validated theme @param {'dark'|'light'} mode @returns {Record<string,string>} */
export function themeVars(theme, mode) {
  const out = {};
  for (const [k, v] of Object.entries(theme[mode] || {})) {
    out[`--${k}`] = v;
    if (k === 'accent-fill') out['--color-accent'] = v;
    else if (k !== 'focus-ring') out[`--color-${k}`] = v;
    for (const a of ALIASES[k] || []) out[`--color-${a}`] = v;
  }
  const { fonts = {}, radius = {}, mascot = {} } = theme;
  if (fonts.sans) out['--font-sans'] = fonts.sans;
  if (fonts.mono) out['--font-mono'] = fonts.mono;
  if (radius.s) { out['--radius-s'] = radius.s; out['--radius-inner'] = radius.s; out['--radius-sm'] = radius.s; }
  if (radius.m) { out['--radius-m'] = radius.m; out['--radius-panel'] = radius.m; }
  for (const k of MASCOT_KEYS) if (mascot[k] && k !== 'bird') out[`--${k}`] = mascot[k];
  return out;
}

/** @param {string} name @returns {string} matches ^[a-z0-9-]{1,40}$ ("theme" when nothing usable remains) */
export function slugOf(name) {
  const s = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return s || 'theme';
}
