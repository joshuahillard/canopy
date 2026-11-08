import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "restart-server.ps1");
const src = fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => !l.trimStart().startsWith("#")).join("\n");

test("restart-server ends the task and waits for it to stop before /Run", () => {
  const end = src.indexOf("/End");
  const wait = src.search(/\.State[^\n]*Running/);
  const run = src.indexOf("/Run");
  assert.ok(end > 0 && wait > 0 && run > 0, "needs /End, a State wait and /Run");
  assert.ok(end < run && wait < run, "/End and the state wait come before /Run");
});

test("restart-server exits 1 when healthz fails", () => {
  const m = src.match(/catch\s*\{([^}]*)\}/);
  assert.ok(m, "healthz catch block");
  assert.match(m[1], /exit 1/);
});

test("restart-server never kills by image name", () => {
  assert.doesNotMatch(src, /\/IM/i);
  assert.doesNotMatch(src, /Stop-Process\s+-Name/i);
});

test("restart-server parses", { skip: spawnSync("pwsh", ["-NoProfile", "-Command", "1"]).error ? "no pwsh" : false }, () => {
  const cmd = `$e=$null;[void][System.Management.Automation.Language.Parser]::ParseFile('${file.replace(/'/g, "''")}',[ref]$null,[ref]$e);if($e.Count){$e|%{$_.Message};exit 1}`;
  const r = spawnSync("pwsh", ["-NoProfile", "-Command", cmd], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
