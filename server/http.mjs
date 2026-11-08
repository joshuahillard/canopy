import { gzipSync } from "node:zlib";

export const pack = (value) => ({ text: JSON.stringify(value), gzip: null });

export function json(res, code, obj, headers) {
  res.writeHead(code, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(obj));
}

export function readBody(req, res, cb) {
  const chunks = [];
  let size = 0;
  let over = false;
  req.on("data", (c) => {
    if (over) return;
    size += c.length;
    if (size > 1_000_000) { over = true; json(res, 413, { error: "body too large" }); return; }
    chunks.push(c);
  });
  req.on("end", () => {
    if (over) return;
    let body = {};
    const text = Buffer.concat(chunks).toString("utf8");
    if (text.trim()) {
      try { body = JSON.parse(text); } catch { return json(res, 400, { error: "bad JSON" }); }
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(res, 400, { error: "bad JSON" });
    cb(body);
  });
}

export function cachedJson(req, res, body, etag, headers = {}) {
  const common = { "content-type": "application/json", "cache-control": "private, no-cache", vary: "Accept-Encoding", etag, ...headers };
  if (req.headers["if-none-match"] === etag) { res.writeHead(304, common); return res.end(); }
  if (/\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
    body.gzip ??= gzipSync(body.text);
    res.writeHead(200, { ...common, "content-encoding": "gzip", "content-length": body.gzip.length });
    return res.end(body.gzip);
  }
  res.writeHead(200, common);
  res.end(body.text);
}

export const fail = (status, message) => Object.assign(new Error(message), { status });
