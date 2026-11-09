import http from "node:http";
import net from "node:net";
import dns from "node:dns/promises";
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

// Loopback, private, link-local, CGNAT, multicast and reserved ranges. Cluster pod and service ranges fall in these.
const PRIVATE = new net.BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]]) PRIVATE.addSubnet(a, n, "ipv4");
for (const [a, n] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96]]) PRIVATE.addSubnet(a, n, "ipv6");

export function isPrivateAddress(ip) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (v4) return PRIVATE.check(v4, "ipv4");
  return PRIVATE.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4");
}

// Resolves once and returns the address to dial, so a second lookup cannot swap in another address.
export async function resolveTarget(host, { privateOk, lookup = dns.lookup }) {
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  if (!privateOk && addrs.some((a) => isPrivateAddress(a.address))) throw Object.assign(new Error("private address"), { reason: "private address" });
  return addrs[0].address;
}

const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"]);

export function createEgressProxy(config) {
  const servers = (config.listeners || []).map((l) => {
    const allowPorts = l.allowPorts || [443];
    const privateHosts = l.allowPrivateHosts || [];
    const record = (host, port, decision, reason) => console.log(JSON.stringify({ ts: new Date().toISOString(), type: "egress", agent: l.agent, host: norm(host), port, decision, ...(reason ? { reason } : {}) }));
    // Returns the address to dial, or null when denied.
    const decide = async (host, port) => {
      const privateOk = hostAllowed(host, privateHosts);
      if (!(privateOk || hostAllowed(host, l.allowHosts)) || !allowPorts.includes(port)) { record(host, port, "deny", "not allowlisted"); return null; }
      try {
        const address = await resolveTarget(bare(host), { privateOk });
        record(host, port, "allow");
        return address;
      } catch (e) {
        record(host, port, "deny", e.reason || "lookup failed");
        return null;
      }
    };
    const server = http.createServer(async (req, res) => {
      if (!/^https?:\/\//i.test(req.url)) {
        if (req.url === "/healthz") { res.writeHead(200); return res.end("ok"); }
        res.writeHead(400);
        return res.end();
      }
      let url;
      try { url = new URL(req.url); } catch { res.writeHead(400); return res.end(); }
      const host = bare(url.hostname);
      const port = Number(url.port) || (url.protocol === "https:" ? 443 : 80);
      const address = await decide(host, port);
      if (!address) { res.writeHead(403); return res.end("denied"); }
      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k) && !k.startsWith("proxy-")) headers[k] = v;
      const up = http.request({ host: address, port, method: req.method, path: url.pathname + url.search, headers }, (ur) => {
        const out = {};
        for (const [k, v] of Object.entries(ur.headers)) if (!HOP.has(k)) out[k] = v;
        res.writeHead(ur.statusCode, out);
        ur.pipe(res);
      });
      up.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(up);
    });
    server.on("connect", async (req, socket, head) => {
      const m = /^(?:\[([^\]]+)\]|([^:]+)):(\d+)$/.exec(req.url);
      if (!m) { socket.end("HTTP/1.1 400 Bad Request\r\n\r\n"); return; }
      const host = m[1] || m[2];
      const port = Number(m[3]);
      socket.on("error", () => {});
      const address = await decide(host, port);
      if (!address) { socket.end("HTTP/1.1 403 Forbidden\r\n\r\n"); return; }
      const up = net.connect(port, address, () => {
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
