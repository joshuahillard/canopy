import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathsFromTool, repoRoot, contentProject, _resetRoots } from "./contentProject.mjs";

const fwd = (p) => p.replace(/\\/g, "/");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cp-test-"));
const t = fwd(tmp);
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
beforeEach(_resetRoots);

const mk = (p) => { fs.mkdirSync(p, { recursive: true }); return fwd(p); };
const main = mk(path.join(tmp, "agent-watch"));
mk(path.join(main, ".git", "worktrees", "lane"));
const wt = mk(path.join(tmp, "lane", "sub"));
fs.writeFileSync(path.join(tmp, "lane", ".git"), `gitdir: ${main}/.git/worktrees/lane\n`);
const other = mk(path.join(tmp, "other"));
mk(path.join(other, ".git"));
const bare = mk(path.join(tmp, "plain", "x"));

test("worktree .git file resolves to main repo", () => {
  assert.equal(repoRoot(wt), main);
  assert.equal(repoRoot(`${main}/server`), main);
  assert.equal(repoRoot(bare), null);
});

test("alias applies", () => {
  assert.deepEqual(contentProject({ [wt]: 1 }, other, { "agent-watch": "Canopy" }), { name: "Canopy", root: main });
});

test("most-touched repo wins over cwd repo", () => {
  const r = contentProject({ [wt]: 2, [other]: 1, [bare]: 50 }, other);
  assert.equal(r.name, "agent-watch");
});

test("falls back to cwd folder name", () => {
  assert.deepEqual(contentProject({}, bare), { name: "x", root: bare });
  assert.equal(contentProject({}, undefined).name, "Unknown");
});

test("pathsFromTool Read/Edit/Grep", () => {
  assert.deepEqual(pathsFromTool("Read", { file_path: "C:\\a\\b\\f.txt" }), ["C:/a/b"]);
  assert.deepEqual(pathsFromTool("Edit", { file_path: `${t}/agent-watch/f.txt` }), [`${t}/agent-watch`]);
  assert.deepEqual(pathsFromTool("Grep", { path: main }), [main]);
  assert.deepEqual(pathsFromTool("Read", { file_path: "rel/f.txt" }), []);
});

test("pathsFromTool Bash/PowerShell", () => {
  assert.deepEqual(pathsFromTool("Bash", { command: 'cat "C:/Users/joshb/Documents/Library Nook/x.md"' }), ["C:/Users/joshb/Documents/Library Nook"]);
  assert.deepEqual(pathsFromTool("PowerShell", { command: "Get-Content 'C:\\a b\\c.txt'" }), ["C:/a b"]);
  assert.deepEqual(pathsFromTool("Bash", { command: "ls /c/Users/joshb/repo" }), ["C:/Users/joshb/repo"]);
});
