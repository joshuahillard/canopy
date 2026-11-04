// Starts the packaged app's server the way src-tauri/src/lib.rs does and checks /healthz answers.
// Usage: node deploy/smoke-packaged.mjs <resource-dir | --stage | --find>
//   <resource-dir>  folder holding server/, shared/, web/ (Windows: src-tauri/target/release, macOS: Canopy.app/Contents/Resources)
//   --find          look for that folder under src-tauri/target
//   --stage         copy the tauri.conf.json resources into a temp dir with no node_modules (local test of the layout)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { killTree } from "../server/platform.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = process.argv[2];
const fail = (m) => { console.error("SMOKE FAIL: " + m); process.exit(1); };
if (!arg) fail("usage: smoke-packaged.mjs <resource-dir | --find | --stage>");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-smoke-"));
let res = arg;
if (arg === "--stage") {
  res = path.join(tmp, "res");
  for (const d of ["server", "shared", "web/dist", "web/src"]) fs.cpSync(path.join(repo, d), path.join(res, d), { recursive: true });
} else if (arg === "--find") {
  const hits = [];
  const walk = (d, depth) => {
    if (depth > 7 || !fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && e.name === "server" && fs.existsSync(path.join(p, "server.mjs"))) hits.push(d);
      else if (e.isDirectory() && e.name !== "deps" && e.name !== "incremental" && e.name !== "build") walk(p, depth + 1);
    }
  };
  walk(path.join(repo, "src-tauri", "target"), 0);
  res = hits[0];
  if (!res) fail("no bundled server/server.mjs found under src-tauri/target");
}
res = path.resolve(res);
const script = path.join(res, "server", "server.mjs");
if (!fs.existsSync(script)) fail("missing " + script);
if (fs.existsSync(path.join(res, "node_modules")) || fs.existsSync(path.join(res, "server", "node_modules"))) fail("bundle has node_modules; the real app does not");

const port = 20000 + Math.floor(Math.random() * 20000);
const env = {
  ...process.env, PORT: String(port), HOST: "127.0.0.1",
  CANOPY_DATA: path.join(tmp, "data"), CANOPY_SESSIONS: path.join(tmp, "sessions"), CANOPY_CONFIG: path.join(tmp, "config.json"),
  ...(process.platform === "darwin" ? { CANOPY_STANDALONE: "1" } : {}),
};
// cwd is the process cwd of the app, not the bundle: run from an empty dir so only the resource layout is available.
const child = spawn(process.execPath, [script], { cwd: tmp, env, stdio: ["ignore", "ignore", "pipe"], detached: process.platform !== "win32", windowsHide: true });
let err = "", exited = null;
child.stderr.on("data", (d) => { err += d; });
child.on("exit", (code, sig) => { exited = `exit code ${code} signal ${sig}`; });

let ok = false, body = "";
const end = Date.now() + 30000;
while (Date.now() < end && !exited) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(2000) });
    body = `${r.status} ${(await r.text()).slice(0, 200)}`;
    if (r.ok) { ok = true; break; }
  } catch {}
  await new Promise((r) => setTimeout(r, 500));
}
if (ok) await new Promise((r) => setTimeout(r, 1500)); // the 0.2.x bug closed the server shortly after launch
const stillUp = !exited;
killTree(child);
await new Promise((r) => setTimeout(r, 500));
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
if (ok && stillUp) { console.log(`SMOKE OK: ${script} answered /healthz on ${port}: ${body}`); process.exit(0); }
console.error(`SMOKE FAIL: ${exited ?? "no healthy answer in 30 s"}; last response: ${body || "none"}\n--- server stderr ---\n${err}`);
process.exit(1);
