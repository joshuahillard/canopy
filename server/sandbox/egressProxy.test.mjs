import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { createEgressProxy, hostAllowed } from "./egressProxy.mjs";

test("hostAllowed rules", () => {
  assert.equal(hostAllowed("API.Example.com.", ["api.example.com"]), true);
  assert.equal(hostAllowed("a.b.example.com", ["*.example.com"]), true);
  assert.equal(hostAllowed("example.com", ["*.example.com"]), false);
  assert.equal(hostAllowed("evilexample.com", ["*.example.com"]), false);
  assert.equal(hostAllowed("127.0.0.1", ["127.0.0.1"]), true);
  assert.equal(hostAllowed("127.0.0.1", ["*.0.0.1"]), false);
  assert.equal(hostAllowed("x.test", []), false);
});

async function setup(t, listener) {
  const target = http.createServer((req, res) => res.end("target-ok")).listen(0, "127.0.0.1");
  await new Promise((r) => target.on("listening", r));
  const tport = target.address().port;
  const logs = [];
  const orig = console.log;
  console.log = (s) => logs.push(s);
  const proxy = createEgressProxy({ listeners: [{ agent: "claude", port: 0, ...listener(tport) }] });
  await proxy.listen();
  const pport = proxy.servers[0].address().port;
  t.after(async () => { console.log = orig; await proxy.close(); target.closeAllConnections?.(); target.close(); });
  return { tport, pport, logs };
}

const viaProxy = (pport, tport, host = "127.0.0.1") => new Promise((resolve, reject) => {
  http.get({ host: "127.0.0.1", port: pport, path: `http://${host}:${tport}/x`, headers: { host: `${host}:${tport}` } }, (res) => {
    let body = "";
    res.on("data", (d) => (body += d));
    res.on("end", () => resolve({ status: res.statusCode, body }));
  }).on("error", reject);
});

const connect = (pport, hostPort) => new Promise((resolve) => {
  const s = net.connect(pport, "127.0.0.1", () => s.write(`CONNECT ${hostPort} HTTP/1.1\r\nHost: ${hostPort}\r\n\r\n`));
  let data = "";
  s.on("data", (d) => { data += d; if (data.includes("\r\n\r\n")) { s.destroy(); resolve(data.split("\r\n")[0]); } });
});

test("plain HTTP allow and deny, with logs", async (t) => {
  const { tport, pport, logs } = await setup(t, (p) => ({ allowHosts: ["127.0.0.1"], allowPorts: [p] }));
  const ok = await viaProxy(pport, tport);
  assert.deepEqual(ok, { status: 200, body: "target-ok" });
  const denied = await viaProxy(pport, tport, "localhost");
  assert.equal(denied.status, 403);
  const rec = logs.map((l) => JSON.parse(l));
  assert.deepEqual(rec.map((r) => r.decision), ["allow", "deny"]);
  assert.equal(rec[0].type, "egress");
  assert.equal(rec[0].agent, "claude");
  assert.equal(rec[0].port, tport);
});

test("port rules deny by default port list", async (t) => {
  const { tport, pport } = await setup(t, () => ({ allowHosts: ["127.0.0.1"] }));
  assert.equal((await viaProxy(pport, tport)).status, 403);
  assert.match(await connect(pport, `127.0.0.1:${tport}`), / 403 /);
});

test("CONNECT allow tunnels and wildcard does not match IP", async (t) => {
  const { tport, pport } = await setup(t, (p) => ({ allowHosts: ["127.0.0.1"], allowPorts: [p] }));
  assert.match(await connect(pport, `127.0.0.1:${tport}`), / 200 /);
  assert.match(await connect(pport, `localhost:${tport}`), / 403 /);
  const s = await setup(t, (p) => ({ allowHosts: ["*.0.0.1"], allowPorts: [p] }));
  assert.match(await connect(s.pport, `127.0.0.1:${s.tport}`), / 403 /);
});

test("healthz on the proxy port", async (t) => {
  const { pport } = await setup(t, () => ({ allowHosts: [] }));
  const res = await fetch(`http://127.0.0.1:${pport}/healthz`);
  assert.equal(res.status, 200);
});
