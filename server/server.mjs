import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { emptyState, reduce, markStale } from "../shared/reduce.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(HERE, "..", "web", "dist");
const LESSONS = path.join(HERE, "..", "lessons.md");
const HOSTS = { "10.0.0.248": "MAIN-PC", "10.0.0.48": "STREAM-PC" };
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".map": "application/json",
};

const normIp = (a = "") => a.replace(/^::ffff:/, "");
const defaultAllow = (addr) => {
  const ip = normIp(addr);
  return ip === "127.0.0.1" || ip === "::1" || /^10\.0\.0\.\d{1,3}$/.test(ip);
};

const dayFile = (dir, d = new Date()) => path.join(dir, d.toISOString().slice(0, 10) + ".jsonl");
const clipJson = (v, max) => {
  const t = typeof v === "string" ? v : JSON.stringify(v);
  if (t.length <= max) return v;
  return { _truncated: true, text: t.slice(0, max) };
};

function readLines(file) {
  try {
    return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).flatMap((l) => {
      try { return [JSON.parse(l)]; } catch { return []; }
    });
  } catch { return []; }
}

export function parseLessons(text) {
  const lessons = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("- ")) continue;
    const m = /^(\d{4}-\d{2}-\d{2}):\s*(.*)$/.exec(line.slice(2).trim());
    lessons.push(m ? { date: m[1], text: m[2] } : { date: "", text: line.slice(2).trim() });
  }
  return lessons;
}

export function createServer({ dataDir, lessonsFile = LESSONS, allow = defaultAllow, staleEveryMs = 60_000, staleAfterMs, distDir = DIST } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const started = Date.now();
  let state = emptyState();
  for (const ev of readLines(dayFile(dataDir))) state = reduce(state, ev);
  let todayKey = new Date().toDateString();
  let today = readLines(dayFile(dataDir));
  const clients = new Set();
  let writeChain = Promise.resolve();

  const send = (res, type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  const json = (res, code, obj, headers) => {
    res.writeHead(code, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(obj));
  };

  function listEvents(since, limit) {
    const files = fs.readdirSync(dataDir).filter((f) => f.endsWith(".jsonl")).sort();
    const out = [];
    for (let i = files.length - 1; i >= 0 && out.length < limit; i--) {
      const evs = readLines(path.join(dataDir, files[i])).filter((e) => !since || e.ts > since);
      out.unshift(...evs);
    }
    return out.slice(-limit);
  }

  function serveStatic(res, pathname) {
    if (!fs.existsSync(distDir)) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end("<!doctype html><title>Agent Watch</title><p>Agent Watch server is running. Build the web app to see the board.</p>");
    }
    let file = path.join(distDir, decodeURIComponent(pathname));
    if (!file.startsWith(distDir)) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(distDir, "index.html");
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" });
      res.end(buf);
    });
  }

  const server = http.createServer((req, res) => {
    const remote = req.socket.remoteAddress ?? "";
    if (!allow(remote)) { res.writeHead(403); return res.end(); }
    const url = new URL(req.url, "http://x");
    const { pathname } = url;

    if (req.method === "POST" && pathname.startsWith("/hooks/")) {
      let event;
      try { event = decodeURIComponent(pathname.slice(7)); } catch { res.writeHead(400); return res.end(); }
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        res.writeHead(200, { "content-length": "0" });
        res.end();
        let body;
        try { body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { return; }
        if (!body || typeof body !== "object") return;
        const ip = normIp(remote);
        const ev = {
          ...body,
          ts: new Date().toISOString(),
          host: req.headers["x-agent-host"] || HOSTS[ip] || ip,
          event,
        };
        if (ev.tool_input !== undefined) ev.tool_input = clipJson(ev.tool_input, 4096);
        if (ev.tool_response !== undefined) ev.tool_response = clipJson(ev.tool_response, 2048);
        const line = JSON.stringify(ev) + "\n";
        writeChain = writeChain.then(() => fs.promises.appendFile(dayFile(dataDir), line)).catch(() => {});
        if (new Date().toDateString() !== todayKey) { todayKey = new Date().toDateString(); today = []; }
        today.push(ev);
        state = reduce(state, ev);
        for (const c of clients) send(c, "event", ev);
      });
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }

    if (pathname === "/api/state") return json(res, 200, state);
    if (pathname === "/healthz") {
      return json(res, 200, { ok: true, sessions: Object.keys(state.sessions).length, uptime: Math.round((Date.now() - started) / 1000) });
    }
    if (pathname === "/api/events") {
      const limit = Math.max(1, parseInt(url.searchParams.get("limit") ?? "500", 10) || 500);
      return json(res, 200, listEvents(url.searchParams.get("since"), limit));
    }
    if (pathname === "/api/version") {
      const mtime = (f) => { try { return fs.statSync(path.join(distDir, f)).mtimeMs; } catch { return 0; } };
      const version = Math.max(mtime("app.js"), mtime("app.css"), mtime("live.js"));
      return json(res, 200, { version, builtAt: version ? new Date(version).toISOString() : null }, { "cache-control": "no-store" });
    }
    if (pathname === "/api/lessons") {
      let text = "";
      try { text = fs.readFileSync(lessonsFile, "utf8"); } catch {}
      return json(res, 200, { lessons: parseLessons(text) });
    }
    if (pathname === "/api/stats") {
      const n = Math.min(1440, Math.max(1, parseInt(url.searchParams.get("minutes") ?? "60", 10) || 60));
      const to = Math.floor(Date.now() / 60000) * 60000;
      const from = to - (n - 1) * 60000;
      const minutes = Array.from({ length: n }, (_, i) => ({ t: from + i * 60000, byHost: {}, byEvent: {} }));
      for (const ev of today) {
        const i = Math.floor((Date.parse(ev.ts) - from) / 60000);
        if (i < 0 || i >= n) continue;
        const b = minutes[i];
        b.byHost[ev.host] = (b.byHost[ev.host] ?? 0) + 1;
        b.byEvent[ev.event] = (b.byEvent[ev.event] ?? 0) + 1;
      }
      return json(res, 200, { from, to: to + 60000, minutes });
    }
    if (pathname === "/api/stream") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      send(res, "state", state);
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    serveStatic(res, pathname);
  });

  // shared markStale uses a fixed 30 min threshold; shift "now" to emulate a custom one
  const staleShiftMs = staleAfterMs === undefined ? 0 : 30 * 60 * 1000 - staleAfterMs;
  const staleTimer = setInterval(() => {
    const next = markStale(state, new Date(Date.now() + staleShiftMs).toISOString());
    if (next === state) return;
    state = next;
    for (const c of clients) send(c, "state", state);
  }, staleEveryMs);
  const pingTimer = setInterval(() => {
    for (const c of clients) send(c, "ping", {});
  }, 15_000);
  staleTimer.unref();
  pingTimer.unref();

  server.on("close", () => {
    clearInterval(staleTimer);
    clearInterval(pingTimer);
  });
  server.closeClients = () => { for (const c of clients) c.end(); clients.clear(); };
  server.flush = () => writeChain;
  return server;
}

export function main() {
  const port = Number(process.env.PORT ?? 8790);
  const dataDir = process.env.AGENT_WATCH_DATA ?? path.join(process.env.LOCALAPPDATA ?? process.cwd(), "AgentWatch", "events");
  const server = createServer({ dataDir });
  server.listen(port, "0.0.0.0", () => console.log(`agent-watch listening on ${port}, data ${dataDir}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
