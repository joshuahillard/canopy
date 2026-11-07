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
  const h = u.hostname.toLowerCase();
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

function svgErrors(name, svg) {
  const errors = [];
  const bad = (why) => errors.push(`${name} ${why}`);
  if (bytes(svg) > MAX_SVG) bad("is larger than 64 KB");
  if (/<\s*(script|foreignObject|iframe|embed|object)/i.test(svg)) bad("has a script, foreignObject, iframe, embed or object element");
  if (/<!ENTITY|<!DOCTYPE/i.test(svg)) bad("has a DOCTYPE or ENTITY");
  if (/[\s"'/]on[a-z]+\s*=/i.test(svg)) bad("has an event attribute");
  if (/javascript:/i.test(svg)) bad("has javascript:");
  if (/@import/i.test(svg)) bad("has @import");
  for (const m of svg.matchAll(/(?:xlink:)?href\s*=\s*(["']?)\s*([^"'\s>]*)/gi)) if (!m[2].startsWith("#")) bad("has a link that does not start with #");
  for (const m of svg.matchAll(/url\s*\(\s*(["']?)\s*([^)"']*)/gi)) if (!m[2].startsWith("#")) bad("has a url( that does not start with #");
  return errors;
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
