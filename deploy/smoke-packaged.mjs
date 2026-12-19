// Starts the packaged app's server the way src-tauri/src/lib.rs does and checks /healthz answers.
// Usage: node deploy/smoke-packaged.mjs <resource-dir | --stage | --find>
//   <resource-dir>  folder holding server/, shared/, web/ (Windows: src-tauri/target/release, macOS: Canopy.app/Contents/Resources)
//   --find          look for that folder under src-tauri/target
//   --stage         copy the tauri.conf.json resources into a temp dir (local test of the layout)
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { killTree } from "../server/platform.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = process.argv[2];
if (!arg) { console.error("SMOKE FAIL: usage: smoke-packaged.mjs <resource-dir | --find | --stage>"); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-smoke-"));
const fail = (m) => { console.error("SMOKE FAIL: " + m); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(1); };
let res = arg;
if (arg === "--stage") {
  res = path.join(tmp, "res");
  for (const d of ["server", "shared", "web/dist", "web/src", "tools/install_hooks.py", "tools/forest_context.py", "node_modules/@lydell"]) fs.cpSync(path.join(repo, d), path.join(res, d), { recursive: true });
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
// The app ships only the terminal's node-pty; any other package would hide an import the real app cannot resolve.
const bundled = fs.existsSync(path.join(res, "node_modules")) ? fs.readdirSync(path.join(res, "node_modules")) : [];
if (bundled.some((d) => d !== "@lydell") || fs.existsSync(path.join(res, "server", "node_modules"))) fail("bundle has node_modules beyond @lydell/node-pty");
if (!fs.existsSync(path.join(res, "tools", "install_hooks.py"))) fail("bundle has no tools/install_hooks.py for Repair hooks");
// install_hooks.py registers a SessionStart hook that runs forest_context.py from the same folder.
if (!fs.existsSync(path.join(res, "tools", "forest_context.py"))) fail("bundle has no tools/forest_context.py for the SessionStart hook");
// In CI the bundle sits inside the checkout, whose own node_modules would also satisfy these imports.
let ptyMain;
try {
  const own = fs.realpathSync(path.join(res, "node_modules")) + path.sep;
  ptyMain = createRequire(script).resolve("@lydell/node-pty");
  const native = createRequire(ptyMain).resolve(`@lydell/node-pty-${process.platform}-${process.arch}`);
  for (const p of [ptyMain, native]) if (!p.startsWith(own)) fail(`${p} resolves from outside the bundle`);
} catch (e) {
  fail("the bundle does not hold the terminal library: " + e.message);
}
// The native conpty binary loads only when a terminal starts, so start the app's shell.
const probe = "const { platform } = await import(process.argv[1]); const sh = platform.shell();"
  + " const p = (await import(process.argv[2])).default.spawn(sh.file, sh.args, { cols: 80, rows: 24, cwd: process.cwd(), env: process.env });"
  + " p.kill(); process.exit(0);";
const pty = spawnSync(process.execPath, ["--input-type=module", "-e", probe, pathToFileURL(path.join(res, "server", "platform.mjs")).href, pathToFileURL(ptyMain).href],
  { cwd: tmp, encoding: "utf8", windowsHide: true, timeout: 30000 });
if (pty.status !== 0) fail("the bundled terminal cannot start a shell: " + (pty.stderr || pty.error?.message));

const port = 20000 + Math.floor(Math.random() * 20000);
const env = {
  ...process.env, PORT: String(port), HOST: "127.0.0.1",
  CANOPY_DATA_ROOT: path.join(tmp, "root"), CANOPY_DATA: path.join(tmp, "data"), CANOPY_SESSIONS: path.join(tmp, "sessions"), CANOPY_CONFIG: path.join(tmp, "config.json"),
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
