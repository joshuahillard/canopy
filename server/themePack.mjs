import net from "node:net";
import { SVG_ELEMENTS, svgAttrError } from "../shared/svgAllow.mjs";

// Pure checks for the optional "pack" of a .canopy-theme.json file. Nothing here touches disk or the network.
export const NAME = /^(?:[a-z0-9-]+\/)?[a-z0-9_-]+\.(svg|png|jpe?g|webp|gif)$/;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_CSS = 96 * 1024;
export const MAX_SVG = 64 * 1024;
const DATA = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const bytes = (s) => Buffer.byteLength(s, "utf8");

/** True when a download host is a plain DNS name: no IP literal, no localhost, no .local, no port or credentials. */
export function artUrlError(value) {
  let u;
  try { u = new URL(String(value)); } catch { return "is not a valid URL"; }
  if (u.protocol !== "https:") return "must be an https URL";
  if (u.username || u.password || u.port) return "must not carry credentials or a port";
  const h = u.hostname.toLowerCase().replace(/[.]$/, "");
  if (h.includes(":") || h.startsWith("[") || /^[\d.]+$/.test(h) || !h.includes(".") || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return "must use a host name, not an IP address, localhost or .local";
  return null;
}

function cssErrors(css, known) {
  const errors = [];
  if (bytes(css) > MAX_CSS) errors.push("pack.css is larger than 96 KB");
  if (/@import/i.test(css)) errors.push("pack.css must not use @import");
  if (/expression\s*\(/i.test(css)) errors.push("pack.css must not use expression(");
  if (/javascript:/i.test(css)) errors.push("pack.css must not use javascript:");
  if (/behavior\s*:/i.test(css)) errors.push("pack.css must not use behavior:");
  if (/-moz-binding/i.test(css)) errors.push("pack.css must not use -moz-binding");
  if (css.includes("\\")) errors.push("pack.css must not contain backslashes");
  if (/image-set\s*\((?:url\([^)]*\)|[^"')])*["']|\bsrc\s*\(/i.test(css)) errors.push("pack.css must not use src( or image-set( with a string");
  const all = css.match(/url\s*\(/gi)?.length ?? 0;
  let seen = 0;
  for (const m of css.matchAll(/url\s*\(\s*(["']?)([^)"']*)\1\s*\)/gi)) {
    seen++;
    const ref = m[2].trim();
    if (!ref.startsWith("#") && !known.has(ref)) errors.push(`pack.css url(${ref}) is not a file in this theme`);
  }
  if (seen !== all) errors.push("pack.css has a url( that is not a plain file name");
  return errors;
}

/** True for an address a theme download must never reach: loopback, private, link-local, unique-local, CGNAT, 0.0.0.0/8. */
export function blockedAddress(address) {
  const a = String(address).toLowerCase();
  const kind = net.isIP(a);
  if (kind === 4) {
    const [p, q] = a.split(".").map(Number);
    return p === 0 || p === 10 || p === 127 || (p === 169 && q === 254) || (p === 172 && q >= 16 && q <= 31) || (p === 192 && q === 168) || (p === 100 && q >= 64 && q <= 127);
  }
  if (kind !== 6) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) return blockedAddress(mapped[1]);
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(a);
  if (hex) { const hi = parseInt(hex[1], 16), lo = parseInt(hex[2], 16); return blockedAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`); }
  const first = parseInt(a.split(":")[0] || "0", 16);
  return a === "::1" || a === "::" || (first & 0xffc0) === 0xfe80 || (first & 0xfe00) === 0xfc00;
}

const BAD_ENTITY = /&(?!(?:amp|lt|gt|quot|apos);)/;
const TAG = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=\/>"']+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/y;
const ATTR = /([^\s=\/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Walks the SVG as XML and reports anything outside the element and attribute allowlist. */
function svgAllowErrors(svg) {
  const errors = [];
  const stack = [];
  let roots = 0;
  let i = 0;
  const head = /^\s*<\?xml[^>]*\?>/.exec(svg);
  if (head) i = head[0].length;
  while (i < svg.length && errors.length < 5) {
    if (svg[i] !== "<") {
      const j = svg.indexOf("<", i);
      const text = svg.slice(i, j < 0 ? svg.length : j);
      if (BAD_ENTITY.test(text)) return ["has an entity other than the five XML ones"];
      if (!stack.length && text.trim()) return ["has text outside the svg element"];
      i = j < 0 ? svg.length : j;
      continue;
    }
    if (svg.startsWith("<!--", i)) {
      const end = svg.indexOf("-->", i + 4);
      if (end < 0 || svg.slice(i + 4, end).includes("--")) return ["has a malformed comment"];
      i = end + 3;
      continue;
    }
    TAG.lastIndex = i;
    const m = TAG.exec(svg);
    if (!m) return ["has markup that is not plain elements"];
    const [whole, closing, name, attrs, selfClose] = m;
    i += whole.length;
    if (!SVG_ELEMENTS.has(name)) { errors.push(`has element ${name}, which is not allowed`); continue; }
    if (closing) {
      if (stack.pop() !== name) return ["has mismatched tags"];
      continue;
    }
    const seen = new Set();
    for (const a of attrs.matchAll(ATTR)) {
      const value = a[2] ?? a[3] ?? "";
      const why = seen.has(a[1]) ? "is repeated" : BAD_ENTITY.test(value) ? "has an entity other than the five XML ones" : svgAttrError(a[1], value);
      seen.add(a[1]);
      if (why) errors.push(`${name}: ${why}`);
    }
    if (!stack.length && (name !== "svg" || ++roots > 1)) return ["must have one svg root"];
    if (!selfClose) stack.push(name);
  }
  if (!errors.length && (stack.length || roots !== 1)) return ["is not a complete svg"];
  return errors;
}

function svgErrors(name, svg) {
  if (bytes(svg) > MAX_SVG) return [`${name} is larger than 64 KB`];
  return svgAllowErrors(svg).map((why) => `${name} ${why}`);
}

/** Checks a pack object. Returns { ok, errors } or { ok, pack: { css, files, art } }. */
export function validatePack(pack) {
  const errors = [];
  if (!pack || typeof pack !== "object" || Array.isArray(pack)) return { ok: false, errors: ["pack must be an object"] };
  for (const k of Object.keys(pack)) if (!["css", "files", "art"].includes(k)) errors.push(`pack.${k} is not allowed`);
  const plain = (v) => v && typeof v === "object" && !Array.isArray(v);
  if (pack.css !== undefined && typeof pack.css !== "string") errors.push("pack.css must be text");
  if (pack.files !== undefined && !plain(pack.files)) errors.push("pack.files must be an object");
  if (pack.art !== undefined && !plain(pack.art)) errors.push("pack.art must be an object");
  if (errors.length) return { ok: false, errors };
  const files = pack.files ?? {};
  const art = pack.art ?? {};
  for (const [name, content] of Object.entries(files)) {
    const m = NAME.exec(name);
    if (!m) { errors.push(`pack.files name "${name}" is not allowed`); continue; }
    if (typeof content !== "string") { errors.push(`${name} must be text`); continue; }
    if (m[1] === "svg") errors.push(...svgErrors(name, content));
    else if (!DATA.test(content)) errors.push(`${name} must be a data:image base64 string`);
  }
  for (const [name, url] of Object.entries(art)) {
    const m = NAME.exec(name);
    if (!m || m[1] === "svg") { errors.push(`pack.art name "${name}" is not allowed`); continue; }
    if (name in files) errors.push(`${name} is in both files and art`);
    const why = typeof url === "string" ? artUrlError(url) : "must be a URL string";
    if (why) errors.push(`pack.art ${name} ${why}`);
  }
  if (pack.css !== undefined) errors.push(...cssErrors(pack.css, new Set([...Object.keys(files), ...Object.keys(art)])));
  return errors.length ? { ok: false, errors } : { ok: true, pack: { css: pack.css, files, art } };
}
