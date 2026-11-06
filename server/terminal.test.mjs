import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { createServer } from "./server.mjs";
import { createAuth } from "./auth.mjs";
import { isLoopback, terminalGuard, resolveCwd, attachTerminal } from "./terminal.mjs";
import { platform } from "./platform.mjs";

const req = (addr, origin, host = "localhost:8790") => ({ socket: { remoteAddress: addr }, headers: { host, ...(origin ? { origin } : {}) } });
const cross = (r) => { try { return new URL(r.headers.origin).host !== r.headers.host; } catch { return true; } };

test("guard: loopback only, Origin required, same site", () => {
  assert.ok(isLoopback("::ffff:127.0.0.1") && isLoopback("::1") && isLoopback("127.0.0.1"));
  assert.ok(!isLoopback("192.168.1.5"));
  assert.ok(terminalGuard(req("::ffff:127.0.0.1", "http://localhost:8790"), cross));
  assert.ok(!terminalGuard(req("192.168.1.5", "http://localhost:8790"), cross));
  assert.ok(!terminalGuard(req("127.0.0.1"), cross));
  assert.ok(!terminalGuard(req("127.0.0.1", "http://evil.example"), cross));
  assert.ok(!terminalGuard({ ...req("127.0.0.1", "http://localhost:8790"), headers: { host: "localhost:8790", origin: "http://localhost:8790", "x-forwarded-for": "1.2.3.4" } }, cross));
  assert.ok(terminalGuard(req("192.168.1.5", "http://localhost:8790"), cross, { authed: true }));
  assert.ok(!terminalGuard(req("192.168.1.5"), cross, { authed: true }));
  assert.ok(!terminalGuard(req("192.168.1.5", "http://evil.example"), cross, { authed: true }));
});

test("resolveCwd falls back to home", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "aw-term-"));
  assert.equal(resolveCwd(d), d);
  assert.equal(resolveCwd(path.join(d, "missing")), os.homedir());
  assert.equal(resolveCwd(null), os.homedir());
});

const fakePty = () => {
  const p = { writes: [], sizes: [], killed: 0, write: (d) => p.writes.push(d), resize: (c, r) => p.sizes.push([c, r]), kill: () => { p.killed++; }, onData: (f) => { p.data = f; }, onExit: (f) => { p.exit = f; } };
  return p;
};
const fakeWs = () => { const w = new EventEmitter(); w.sent = []; w.closed = 0; w.send = (t) => w.sent.push(t); w.close = () => { w.closed++; }; return w; };
const flush = () => new Promise((r) => setImmediate(r));

test("attachTerminal pipes data, input, resize; kills on close", async () => {
  const pty = fakePty(), ws = fakeWs(), terminals = new Set();
  let args;
  attachTerminal(ws, { cwd: os.tmpdir(), terminals, spawnPty: (...a) => { args = a; return pty; } });
  await flush();
  assert.equal(args[0], platform.shell().file);
  assert.equal(terminals.size, 1);
  pty.data("hello");
  assert.deepEqual(ws.sent, ["hello"]);
  ws.emit("message", JSON.stringify({ t: "i", d: "ls\r" }));
  ws.emit("message", JSON.stringify({ t: "r", cols: 100, rows: 30 }));
  ws.emit("message", "not json");
  assert.deepEqual(pty.writes, ["ls\r"]);
  assert.deepEqual(pty.sizes, [[100, 30]]);
  ws.emit("close");
  assert.equal(pty.killed, 1);
  assert.equal(terminals.size, 0);
});

test("pty exit closes the socket; handle.kill kills the pty", async () => {
  const pty = fakePty(), ws = fakeWs();
  attachTerminal(ws, { terminals: new Set(), spawnPty: () => pty });
  await flush();
  pty.exit();
  assert.equal(ws.closed, 1);
  const pty2 = fakePty(), ws2 = fakeWs();
  const h2 = attachTerminal(ws2, { terminals: new Set(), spawnPty: () => pty2 });
  await flush();
  h2.kill();
  assert.equal(pty2.killed, 1);
  assert.equal(ws2.closed, 1);
});

const rawUpgrade = (port, headers) => new Promise((resolve) => {
  const s = net.connect(port, "127.0.0.1", () => {
    const h = { Host: `127.0.0.1:${port}`, Upgrade: "websocket", Connection: "Upgrade", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version": "13", ...headers };
    s.write(`GET /ws/terminal HTTP/1.1\r\n${Object.entries(h).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n`);
  });
  let out = "";
  s.on("data", (d) => { out += d; if (out.includes("\r\n")) { s.destroy(); resolve(out.split("\r\n")[0]); } });
  s.on("close", () => resolve(out.split("\r\n")[0]));
});

test("server: terminal upgrade refused for evil or missing Origin, accepted for same origin", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir, spawnPty: () => fakePty() });
  const port = await new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));
  try {
    assert.match(await rawUpgrade(port, { Origin: "http://evil.example" }), /403/);
    assert.match(await rawUpgrade(port, {}), /403/);
    assert.match(await rawUpgrade(port, { Origin: `http://127.0.0.1:${port}` }), /101/);
    const lim = await fetch(`http://127.0.0.1:${port}/api/limits?refresh=1`, { headers: { Origin: "http://evil.example" } });
    assert.equal(lim.status, 403);
  } finally {
    server.closeClients(); server.closeAllConnections(); await new Promise((r) => server.close(r));
  }
});

test("server: remote client with access token gets the terminal, others do not", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const secretsDir = path.join(dir, "secrets");
  const auth = createAuth(secretsDir);
  const issued = auth.accessToken();
  const server = createServer({ dataDir: dir, spawnPty: () => fakePty(), isLocal: () => false, secretsDir, auth });
  const port = await new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));
  const same = `http://127.0.0.1:${port}`;
  try {
    assert.match(await rawUpgrade(port, { "x-canopy-token": issued, Origin: same }), /101/);
    assert.match(await rawUpgrade(port, { Origin: same }), /401/);
    assert.match(await rawUpgrade(port, { "x-canopy-token": issued, Origin: "http://evil.example" }), /403/);
    assert.match(await rawUpgrade(port, { "x-canopy-token": issued }), /403/);
  } finally {
    server.closeClients(); server.closeAllConnections(); await new Promise((r) => server.close(r));
  }
});

test("server: terminal upgrade refused when the peer address is not allowed", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const secretsDir = path.join(dir, "secrets");
  const auth = createAuth(secretsDir);
  const server = createServer({ dataDir: dir, spawnPty: () => fakePty(), isLocal: () => false, secretsDir, auth, allow: () => false });
  const port = await new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));
  try {
    assert.match(await rawUpgrade(port, { "x-canopy-token": auth.accessToken(), Origin: `http://127.0.0.1:${port}` }), /403/);
  } finally {
    server.closeClients(); server.closeAllConnections(); await new Promise((r) => server.close(r));
  }
});

test("typing and a resize sent before the shell is up are applied once it starts", async () => {
  const pty = fakePty(), ws = fakeWs();
  let start;
  attachTerminal(ws, { cwd: os.tmpdir(), spawnPty: () => new Promise((r) => { start = () => r(pty); }) });
  ws.emit("message", JSON.stringify({ t: "r", cols: 120, rows: 40 }));
  ws.emit("message", JSON.stringify({ t: "i", d: "ls" }));
  start();
  await flush();
  assert.deepEqual(pty.sizes, [[120, 40]]);
  assert.deepEqual(pty.writes, ["ls"]);
});
