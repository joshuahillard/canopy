import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, "install.sh"), "utf8");

test("install.sh retries launchctl bootstrap after the async bootout", () => {
  assert.match(src, /for\s+\w+\s+in\s+1\s+2\s+3\s+4\s+5/);
  assert.match(src, /launchctl bootstrap[^\n]*&& (?:{ ok=1|break)/);
  assert.match(src, /sleep 1/);
});

test("install.sh quotes the repo path in printed commands", () => {
  assert.match(src, /printf .%q./);
  assert.doesNotMatch(src, /echo "\s+cd \$REPO /);
  assert.doesNotMatch(src, /python3 \$REPO\//);
});

test("install.sh is valid bash", () => {
  const r = spawnSync("bash", ["-n", path.join(dir, "install.sh")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("README holds no tab characters", () => {
  assert.doesNotMatch(fs.readFileSync(path.join(dir, "README.md"), "utf8"), /\t/);
});
