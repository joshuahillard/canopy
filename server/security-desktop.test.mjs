import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createAuth } from "./auth.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("remote capabilities grant no powerful permissions; only `retry` is invokable", () => {
  const dir = path.join(root, "src-tauri/capabilities");
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    const cap = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    if (!cap.remote) continue;
    for (const p of cap.permissions) {
      const name = typeof p === "string" ? p : p.identifier;
      assert.doesNotMatch(name, /shell|fs:|process|opener|dialog|updater|http:/, `${f}: ${name}`);
    }
  }
  const lib = read("src-tauri/src/lib.rs");
  const m = lib.match(/generate_handler!\[([^\]]*)\]/);
  assert.ok(m);
  assert.equal(m[1].trim(), "retry");
});

test("updater pins: pubkey set, http transport allowed (OPEN-low)", () => {
  // OPEN-low: the endpoint is the http LAN server URL; the minisign signature is the control.
  const u = JSON.parse(read("src-tauri/tauri.conf.json")).plugins.updater;
  assert.ok(u.pubkey && u.pubkey.length > 0);
  assert.equal(u.dangerousInsecureTransportProtocol, true);
  assert.match(read("src-tauri/src/lib.rs"), /format!\("\{url\}\/api\/shell-update\/latest\.json"\)/);
});

test("install.sh escapes every plist interpolation through xe", () => {
  const sh = read("deploy/install.sh");
  const heredoc = sh.match(/<<PLIST\n([\s\S]*?)\nPLIST/)[1];
  const vars = heredoc.match(/\$\{[^}]+\}|\$[A-Za-z_]\w*/g) ?? [];
  const bare = heredoc.replace(/\$\(xe "[^"]*"\)/g, "").replace(/^\$args/m, ""); // $args is built from xe above
  assert.ok(vars.length > 0);
  assert.doesNotMatch(bare, /\$[{A-Za-z_]/, "unescaped interpolation in plist heredoc");
  assert.match(sh, /\$\(xe "\$a"\)/);

  const fn = sh.match(/^xe\(\) \{.*\}$/m);
  assert.ok(fn, "xe helper missing");
  const r = spawnSync("bash", ["-c", `${fn[0]}\nxe 'a&b<c'`], { encoding: "utf8" });
  if (r.error) return; // bash unavailable
  assert.equal(r.stdout, "a&amp;b&lt;c");
});

test("secrets dir is 0700 and token file 0600", () => {
  const src = read("server/auth.mjs");
  assert.match(src, /mkdirSync\(dir, \{[^}]*mode: 0o700/);
  assert.match(src, /mode: 0o600/);
  if (process.platform === "win32") return;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-sec-"));
  try {
    const dir = path.join(tmp, "secrets");
    createAuth(dir).accessToken();
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(path.join(dir, "access-token")).mode & 0o777, 0o600);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test("no secrets in tracked source; tokens not logged", () => {
  const re = /sk-ant-[\w-]{10,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY/;
  const skip = new Set(["node_modules", "dist", "target", ".git"]);
  const hits = [];
  const walk = (d, top) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!top || ["server", "web", "src-tauri", "deploy", "shared", "tools", "tailer"].includes(e.name)) walk(p, false); }
      else if (/\.(mjs|js|ts|tsx|rs|sh|json|ps1|toml|md|html|css)$/.test(e.name) && e.name !== "security-desktop.test.mjs" && fs.statSync(p).size < 2e6 && re.test(fs.readFileSync(p, "utf8"))) hits.push(p);
    }
  };
  walk(root, true);
  assert.deepEqual(hits, []);

  for (const f of fs.readdirSync(path.join(root, "server")).filter((n) => n.endsWith(".mjs") && !n.endsWith(".test.mjs"))) {
    fs.readFileSync(path.join(root, "server", f), "utf8").split("\n").forEach((line, i) => {
      if (/console\.(log|error)/.test(line) && /accessToken|hookToken/.test(line)) {
        assert.ok(f === "auth.mjs" && /http:\/\/\$\{platform\.machineName\}|console\.log\(auth\.headerFile\)/.test(line), `${f}:${i + 1} logs a token`);
      }
    });
  }
});
