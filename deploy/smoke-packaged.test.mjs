import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const native = `node-pty-${process.platform}-${process.arch}`;

// A bundle with the terminal library inside a folder whose node_modules also has it, as in CI.
function layout(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-smoke-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const res = path.join(dir, "res");
  fs.mkdirSync(path.join(res, "tools"), { recursive: true });
  fs.cpSync(path.join(repo, "server", "platform.mjs"), path.join(res, "server", "platform.mjs"));
  fs.writeFileSync(path.join(res, "server", "server.mjs"), "");
  fs.writeFileSync(path.join(res, "tools", "install_hooks.py"), "");
  fs.writeFileSync(path.join(res, "tools", "forest_context.py"), "");
  fs.cpSync(path.join(repo, "node_modules", "@lydell"), path.join(dir, "node_modules", "@lydell"), { recursive: true });
  fs.cpSync(path.join(repo, "node_modules", "@lydell"), path.join(res, "node_modules", "@lydell"), { recursive: true });
  return res;
}
const smoke = (res) => spawnSync(process.execPath, [path.join(repo, "deploy", "smoke-packaged.mjs"), res], { encoding: "utf8", windowsHide: true, timeout: 60000 });

test("a terminal package found only outside the bundle fails the smoke", (t) => {
  const res = layout(t);
  fs.rmSync(path.join(res, "node_modules", "@lydell", native), { recursive: true });
  const r = smoke(res);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /outside the bundle/);
});

test("a bundled terminal without its native binary fails the smoke", (t) => {
  const res = layout(t);
  fs.rmSync(path.join(res, "node_modules", "@lydell", native, "prebuilds"), { recursive: true });
  const r = smoke(res);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /cannot start a shell/);
});

test("a bundle without the SessionStart hook script fails the smoke", (t) => {
  const res = layout(t);
  fs.rmSync(path.join(res, "tools", "forest_context.py"));
  const r = smoke(res);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /forest_context\.py/);
});

test("the smoke sends the server's data root into its own tmp dir", () => {
  const src = fs.readFileSync(path.join(repo, "deploy", "smoke-packaged.mjs"), "utf8");
  assert.match(src, /CANOPY_DATA_ROOT:\s*path\.join\(tmp,/);
});
