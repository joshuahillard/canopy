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
const NS = { scratch: [] };

test("worktree .git file resolves to main repo", () => {
  assert.equal(repoRoot(wt), main);
  assert.equal(repoRoot(`${main}/server`), main);
  assert.equal(repoRoot(bare), null);
});

test("alias applies", () => {
  assert.deepEqual(contentProject({ [wt]: 1 }, other, { "agent-watch": "Canopy" }, NS), { name: "Canopy", root: main });
});

test("most-touched repo wins over cwd repo", () => {
  const r = contentProject({ [wt]: 2, [other]: 1, [bare]: 50 }, other, {}, NS);
  assert.equal(r.name, "agent-watch");
});

test("falls back to cwd folder name", () => {
  assert.deepEqual(contentProject({}, bare, {}, NS), { name: "x", root: bare });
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
  assert.deepEqual(pathsFromTool("Bash", { command: "ls /c/Users/joshb/repo" }, { platform: "win32" }), ["C:/Users/joshb/repo"]);
});

test("pathsFromTool on macOS: /Users paths, ~ expansion, no drive-letter rewrite", () => {
  const mac = { platform: "darwin", home: "/Users/josh" };
  assert.deepEqual(pathsFromTool("Read", { file_path: "/Users/josh/Documents/Personal/agent-watch/server/x.mjs" }, mac), ["/Users/josh/Documents/Personal/agent-watch/server"]);
  assert.deepEqual(pathsFromTool("Read", { file_path: "~/notes/a.md" }, mac), ["/Users/josh/notes"]);
  assert.deepEqual(pathsFromTool("Bash", { command: 'cat "/Users/josh/Documents/Library Nook/x.md"' }, mac), ["/Users/josh/Documents/Library Nook"]);
  assert.deepEqual(pathsFromTool("Bash", { command: "ls ~/Documents/Personal/repo" }, mac), ["/Users/josh/Documents/Personal/repo"]);
  assert.deepEqual(pathsFromTool("Bash", { command: "ls /c/whatever" }, mac), []);
  assert.deepEqual(pathsFromTool("Read", { file_path: "/a/b/c.txt" }, mac), ["/a/b"]);
});

test("scratch, home and Documents classification", () => {
  const home = mk(path.join(tmp, "home"));
  const docs = mk(path.join(home, "Documents"));
  const scr = mk(path.join(tmp, "scr"));
  const bk = mk(path.join(home, "Backups-local", "job"));
  const o = { scratch: [scr, path.join(home, "Backups-local")], home };
  assert.deepEqual(contentProject({}, scr, {}, o), { name: "Scratch", root: null });
  assert.deepEqual(contentProject({ [scr]: 9 }, scr, {}, o), { name: "Scratch", root: null });
  assert.equal(contentProject({ [wt]: 1, [scr]: 9 }, scr, {}, o).name, "agent-watch");
  assert.deepEqual(contentProject({}, bk, {}, o), { name: "Scratch", root: null });
  assert.deepEqual(contentProject({}, home, {}, o), { name: "Other", root: null });
  assert.deepEqual(contentProject({}, docs, {}, o), { name: "Other", root: null });
  mk(path.join(docs, "Vault", ".git"));
  assert.equal(contentProject({}, `${fwd(docs)}/Vault`, {}, o).name, "Vault");
});

test("old profiles count as home; loose Documents folders take their first folder; other loose folders keep their name", () => {
  const users = mk(path.join(tmp, "Users"));
  const o = { scratch: [], home: `${users}/joshb` };
  assert.deepEqual(contentProject({}, `${users}/Josh`, {}, o), { name: "Other", root: null });
  assert.deepEqual(contentProject({}, `${users}/Josh/Documents/Personal`, {}, o), { name: "Other", root: null });
  assert.equal(contentProject({}, `${users}/Josh/Documents/Personal/aion-capture/frames/ai`, {}, o).name, "aion-capture");
  assert.equal(contentProject({}, `${users}/joshb/Documents/Claude/Projects`, {}, o).name, "Claude");
  assert.equal(contentProject({}, `${users}/joshb/AppData/Local/MonoCode`, {}, o).name, "MonoCode");
});

test("worktree and main share a root; two repos stay separate", () => {
  assert.equal(contentProject({ [wt]: 1 }, wt, {}, NS).root, contentProject({ [main]: 1 }, main, {}, NS).root);
  assert.notEqual(contentProject({ [main]: 1 }, main, {}, NS).root, contentProject({ [other]: 1 }, other, {}, NS).root);
});
