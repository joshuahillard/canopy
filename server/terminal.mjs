import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

const BUFFER = 256 << 10;
const IDLE_MS = 24 * 60 * 60 * 1000;
const ID = /^[\w-]{1,64}$/;
// Close code the page reads as "the shell exited"; its status line is already on screen.
export const EXITED = 4001;

/** The app's data-folder overrides stay out of a shell: a Canopy started from it would open the installed app's real folders. */
export function shellEnv(env = process.env, win = platform.win, agy = platform.agyPath()) {
  const out = { ...env, TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "Canopy" };
  for (const k of ["CANOPY_DATA", "CANOPY_SESSIONS", "CANOPY_CONFIG", "CANOPY_STANDALONE"]) delete out[k];
  // Resume in terminal types `agy`; an install newer than this server is not on its PATH yet.
  if (agy) {
    const p = win ? path.win32 : path.posix, key = Object.keys(out).find((k) => /^path$/i.test(k)) ?? "PATH", dir = p.dirname(agy);
    const dirs = (out[key] ?? "").split(p.delimiter).filter(Boolean);
    if (!dirs.includes(dir)) out[key] = [...dirs, dir].join(p.delimiter);
  }
  // An app started from the Dock has no locale, which breaks accents and emoji in the shell.
  if (!win && !out.LC_ALL && !/UTF-?8/i.test(out.LANG ?? "")) out.LANG = "en_US.UTF-8";
  return out;
}

/** Attach a socket to the shell with this `id`, starting it when none is running. A closed socket leaves the shell running; a `k` message or the handle's kill ends it. */
export function attachTerminal(ws, { cwd, id, spawnPty = defaultSpawn, terminals, sessions = new Map(), idleMs = IDLE_MS }) {
  const known = ID.test(id ?? "");
  const create = () => {
    const s = { pty: null, ws: null, buf: "", exit: false, early: [], timer: null };
    const sh = platform.shell();
    if (known) sessions.set(id, s);
    s.end = () => { clearTimeout(s.timer); terminals?.delete(s); if (sessions.get(id) === s) sessions.delete(id); };
    s.kill = () => { const w = s.ws; s.end(); s.exit = true; try { s.pty?.kill(); } catch {} s.ws = null; w?.close(); };
    s.park = () => { clearTimeout(s.timer); s.timer = setTimeout(s.kill, idleMs); s.timer.unref?.(); };
    // Typing and resizes that arrive while the shell starts are applied once it is up.
    s.apply = (m) => {
      if (!s.pty) s.early.push(m);
      else if (m?.t === "i" && typeof m.d === "string") s.pty.write(m.d);
      else if (m?.t === "r" && m.cols > 0 && m.rows > 0) { try { s.pty.resize(Math.floor(m.cols), Math.floor(m.rows)); } catch {} }
    };
    terminals?.add(s);
    Promise.resolve(spawnPty(sh.file, sh.args, { name: "xterm-256color", cols: 80, rows: 24, cwd: resolveCwd(cwd), env: shellEnv() })).then((p) => {
      if (s.exit) return p.kill();
      s.pty = p;
      p.onData((d) => {
        s.buf = (s.buf + d).slice(-BUFFER);
        s.ws?.send(d);
      });
      p.onExit((e) => {
        const how = e?.signal ? `signal ${e.signal}` : `code ${e?.exitCode ?? 0}`;
        const line = `\r\n\x1b[2m[process exited with ${how}]\x1b[0m\r\n`;
        s.buf += line;
        s.exit = true;
        s.end();
        if (s.ws) { s.ws.send(line); s.ws.close(EXITED); }
        else if (known) { sessions.set(id, s); s.park(); }
      });
      for (const m of s.early.splice(0)) s.apply(m);
    }, () => { s.end(); s.ws?.close(1011); });
    return s;
  };
  const s = (known && sessions.get(id)) || create();
  clearTimeout(s.timer);
  if (s.ws && s.ws !== ws) { const old = s.ws; s.ws = null; old.close(); }
  s.ws = ws;
  if (s.buf) ws.send(s.buf);
  if (s.exit) { sessions.delete(id); s.ws = null; ws.close(EXITED); return s; }
  ws.on("close", () => { if (s.ws === ws) { s.ws = null; s.park(); } });
  ws.on("message", (text) => {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (m?.t === "k") s.kill(); else s.apply(m);
  });
  return s;
}

export function upgradeTerminal(req, socket, { crossSite, terminals, sessions, spawnPty, isLocal, authed }) {
  if (!terminalGuard(req, crossSite, { isLocal, authed })) { socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); socket.destroy(); return; }
  const ws = acceptWebSocket(req, socket);
  if (!ws) return;
  ws.on("close", () => socket.destroy());
  const q = new URL(req.url, "http://x").searchParams;
  attachTerminal(ws, { cwd: q.get("cwd"), id: q.get("id"), spawnPty, terminals, sessions });
}
