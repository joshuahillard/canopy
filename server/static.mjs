import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { cspFor } from "./httpGuard.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".map": "application/json",
};

export function createStatic(distDir, { html } = {}) {
  const gzipCache = new Map();

  function serveStatic(req, res, pathname) {
    if (!fs.existsSync(distDir)) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end("<!doctype html><title>Canopy</title><p>Canopy server is running. Build the web app to see the board.</p>");
    }
    let file;
    try { file = path.join(distDir, decodeURIComponent(pathname)); } catch { res.writeHead(400); return res.end(); }
    const rel = path.relative(distDir, file);
    if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(distDir, "index.html");
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      const ext = path.extname(file);
      if (html && ext === ".html") buf = Buffer.from(html(buf.toString("utf8")));
      const hashed = /-[A-Z0-9]{8}\.js$/.test(file);
      const headers = { "content-type": MIME[ext] ?? "application/octet-stream", "cache-control": hashed ? "public, max-age=31536000, immutable" : "no-cache", vary: "Accept-Encoding" };
      if (ext === ".html") headers["content-security-policy"] = cspFor(buf.toString("utf8"));
      if (/^\.(js|css|html|svg|json)$/.test(ext) && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
        const stat = fs.statSync(file);
        let hit = gzipCache.get(file);
        if (!hit || hit.mtime !== stat.mtimeMs || hit.size !== buf.length) {
          hit = { mtime: stat.mtimeMs, size: buf.length, body: gzipSync(buf) };
          if (stat.size === buf.length) gzipCache.set(file, hit);
          for (const f of gzipCache.keys()) if (!fs.existsSync(f)) gzipCache.delete(f);
        }
        res.writeHead(200, { ...headers, "content-encoding": "gzip", "content-length": hit.body.length });
        return res.end(hit.body);
      }
      res.writeHead(200, headers);
      res.end(buf);
    });
  }

  return serveStatic;
}
