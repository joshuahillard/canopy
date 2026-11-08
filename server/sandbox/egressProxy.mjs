import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const norm = (h) => String(h).toLowerCase().replace(/\.$/, "");
const bare = (h) => h.replace(/^\[|\]$/g, "");

export function hostAllowed(host, allowHosts = []) {
  const h = norm(host);
  return allowHosts.some((rule) => {
    const r = norm(rule);
    if (r.startsWith("*.")) return !net.isIP(h) && h.length > r.length - 1 && h.endsWith(r.slice(1));
    return h === r;
  });
}

const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"]);

export function createEgressProxy(config) {
  const servers = (config.listeners || []).map((l) => {
    const allowPorts = l.allowPorts || [443];
    const decide = (host, port) => {
      const ok = hostAllowed(host, l.allowHosts) && allowPorts.includes(port);
      console.log(JSON.stringify({ ts: new Date().toISOString(), type: "egress", agent: l.agent, host: norm(host), port, decision: ok ? "allow" : "deny" }));
      return ok;
    };
    const server = http.createServer((req, res) => {
      if (!/^https?:\/\//i.test(req.url)) {
        if (req.url === "/healthz") { res.writeHead(200); return res.end("ok"); }
        res.writeHead(400);
        return res.end();
      }
      let url;
      try { url = new URL(req.url); } catch { res.writeHead(400); return res.end(); }
      const host = bare(url.hostname);
      const port = Number(url.port) || (url.protocol === "https:" ? 443 : 80);
      if (!decide(host, port)) { res.writeHead(403); return res.end("denied"); }
      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k) && !k.startsWith("proxy-")) headers[k] = v;
      const up = http.request({ host, port, method: req.method, path: url.pathname + url.search, headers }, (ur) => {
        const out = {};
        for (const [k, v] of Object.entries(ur.headers)) if (!HOP.has(k)) out[k] = v;
        res.writeHead(ur.statusCode, out);
        ur.pipe(res);
      });
      up.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(up);
    });
    server.on("connect", (req, socket, head) => {
      const m = /^(?:\[([^\]]+)\]|([^:]+)):(\d+)$/.exec(req.url);
      if (!m) { socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"); return; }
      const host = m[1] || m[2];
      const port = Number(m[3]);
      if (!decide(host, port)) { socket.end("HTTP/1.1 403 Forbidden\r\n\r\n"); return; }
      const up = net.connect(port, host, () => {
        socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) up.write(head);
        up.pipe(socket);
        socket.pipe(up);
      });
      up.on("error", () => socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n"));
      socket.on("error", () => up.destroy());
      socket.on("close", () => up.destroy());
    });
    return { server, port: l.port };
  });
  return {
    servers: servers.map((s) => s.server),
    listen: () => Promise.all(servers.map(({ server, port }) => new Promise((r) => server.listen(port, r)))),
    close: () => Promise.all(servers.map(({ server }) => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }))),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const file = process.env.CANOPY_EGRESS_CONFIG || "/etc/canopy/egress.json";
  let config;
  try {
    config = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(config.listeners) || !config.listeners.every((l) => Number.isInteger(l.port) && Array.isArray(l.allowHosts))) {
      throw new Error("listeners must be an array of { agent, port, allowHosts }");
    }
  } catch (err) {
    console.error(`egress config ${file} is missing or invalid: ${err.message}`);
    process.exit(1);
  }
  createEgressProxy(config).listen().then(() => console.log(`egress proxy listening on ${config.listeners.map((l) => l.port).join(",")}`));
}
