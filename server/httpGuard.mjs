import { createHash } from "node:crypto";

export const normIp = (a = "") => a.replace(/^::ffff:/, "");

export const crossSite = (req) => {
  if (!req.headers.origin) return false;
  try { return new URL(req.headers.origin).host !== req.headers.host; } catch { return true; }
};

export const proxied = (req) => !!(req.headers["x-forwarded-for"] || req.headers.forwarded || req.headers["x-real-ip"]);

export const hostOf = (h = "") => { try { return new URL(`http://${h}`).hostname.toLowerCase().replace(/^\[|\]$/g, ""); } catch { return ""; } };

// Fetch metadata: the browser says a page on another site started this request.
export const fromBrowserElsewhere = (req) => req.headers["sec-fetch-site"] === "cross-site";

// Inline scripts in a page are allowed by hash, so no other inline script can run. Browsers hash the text with CRLF read as LF.
export function cspFor(html) {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((m) => `'sha256-${createHash("sha256").update(m[1].replace(/\r\n?/g, "\n")).digest("base64")}'`);
  return [
    "default-src 'self'", `script-src 'self' ${hashes.join(" ")}`.trim(), "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self' ws: wss:",
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; ");
}
