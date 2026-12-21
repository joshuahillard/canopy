import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const version = JSON.parse(fs.readFileSync(path.join(here, "..", "src-tauri", "tauri.conf.json"), "utf8")).version;
const latest = (platforms) => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "canopy-check-")), "latest.json");
  fs.writeFileSync(f, JSON.stringify({ version, platforms: Object.fromEntries(platforms.map((k) => [k, { url: "x" }])) }));
  return f;
};
const run = (...args) => {
  try { execFileSync(process.execPath, [path.join(here, "check-release.mjs"), version, ...args], { stdio: "pipe" }); return ""; }
  catch (e) { return e.stderr.toString(); }
};

test("both platforms are required by default", () => {
  assert.match(run("--latest", latest(["darwin-aarch64"])), /missing platform windows-x86_64/);
  assert.equal(run("--latest", latest(["darwin-aarch64", "windows-x86_64"])), "");
});

test("--platform checks one platform only", () => {
  assert.equal(run("--latest", latest(["darwin-aarch64"]), "--platform", "darwin-aarch64"), "");
  assert.match(run("--latest", latest(["darwin-aarch64"]), "--platform", "windows-x86_64"), /missing platform windows-x86_64/);
});
