import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { branches, checkout } from "./gitBranch.mjs";

const root = "/tmp/agent-scratch/canopy-batch/lane5";
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd });

function repo() {
  fs.mkdirSync(root, { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, "repo-"));
  git(dir, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(dir, "a.txt"), "a");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "branch", "other");
  return dir;
}

test("lists branches, switches, refuses dirty or unknown, rejects non-repos", async (t) => {
  const dir = repo();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(await branches(dir), { current: "main", branches: ["main", "other"] });
  assert.equal((await checkout(dir, "other")).current, "other");
  await assert.rejects(checkout(dir, "nope"), { status: 400 });
  await assert.rejects(checkout(dir, "--detach"), { status: 400 });
  git(dir, "switch", "-q", "--detach");
  assert.deepEqual(await branches(dir), { current: "HEAD", branches: ["main", "other"] });
  git(dir, "switch", "-q", "other");
  fs.writeFileSync(path.join(dir, "a.txt"), "changed");
  await assert.rejects(checkout(dir, "main"), { status: 409, message: /uncommitted changes/ });
  const plain = fs.mkdtempSync(path.join(root, "plain-"));
  t.after(() => fs.rmSync(plain, { recursive: true, force: true }));
  await assert.rejects(branches(plain), { status: 409 });
});
