import fs from "node:fs";
import os from "node:os";
import { acceptWebSocket } from "./ws.mjs";
import { platform } from "./platform.mjs";

import { isLoopback } from "./auth.mjs";
import { proxied } from "./httpGuard.mjs";
export { isLoopback };

export const terminalGuard = (req, crossSite, { isLocal = isLoopback, authed = false } = {}) =>
  !!req.headers.origin && !crossSite(req) && ((isLocal(req.socket?.remoteAddress ?? "") && !proxied(req)) || authed);

export function resolveCwd(cwd) {
  try { if (cwd && fs.statSync(cwd).isDirectory()) return cwd; } catch {}
  return os.homedir();
}

const defaultSpawn = async (file, args, opts) => (await import("@lydell/node-pty")).spawn(file, args, opts);

export function attachTerminal(ws, { cwd, spawnPty = defaultSpawn, terminals }) {
  const sh = platform.shell();
  const ready = Promise.resolve(spawnPty(sh.file, sh.args, { name: "xterm-256color", cols: 80, rows: 24, cwd: resolveCwd(cwd), env: process.env }));
  let pty = null;
  let closed = false;
  // Typing and resizes that arrive while the shell starts are applied once it is up.
  const early = [];
  const apply = (m) => {
    if (m?.t === "i" && typeof m.d === "string") pty.write(m.d);
    else if (m?.t === "r" && m.cols > 0 && m.rows > 0) { try { pty.resize(Math.floor(m.cols), Math.floor(m.rows)); } catch {} }
  };
  const kill = () => { try { pty?.kill(); } catch {} };
  const handle = { kill: () => { closed = true; kill(); ws.close(); } };
  terminals?.add(handle);
  ws.on("close", () => { closed = true; terminals?.delete(handle); kill(); });
  ready.then((p) => {
    pty = p;
    if (closed) return kill();
    p.onData((d) => ws.send(d));
    p.onExit(() => { terminals?.delete(handle); ws.close(); });
    for (const m of early.splice(0)) apply(m);
  }, () => { terminals?.delete(handle); ws.close(1011); });
  ws.on("message", (text) => {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (pty) apply(m); else early.push(m);
  });
  return handle;
}

export function upgradeTerminal(req, socket, { crossSite, terminals, spawnPty, isLocal, authed }) {
  if (!terminalGuard(req, crossSite, { isLocal, authed })) { socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); socket.destroy(); return; }
  const ws = acceptWebSocket(req, socket);
  if (!ws) return;
  ws.on("close", () => socket.destroy());
  attachTerminal(ws, { cwd: new URL(req.url, "http://x").searchParams.get("cwd"), spawnPty, terminals });
}
