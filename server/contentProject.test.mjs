import test, { after, beforeEach, mock } from "node:test";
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
const main = mk(path.join(tmp, "canopy"));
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
  assert.deepEqual(contentProject({ [wt]: 1 }, other, { "canopy": "Canopy" }, NS), { name: "Canopy", root: main });
});

test("most-touched repo wins over cwd repo", () => {
  const r = contentProject({ [wt]: 2, [other]: 1, [bare]: 50 }, other, {}, NS);
  assert.equal(r.name, "canopy");
});

test("falls back to cwd folder name", () => {
  assert.deepEqual(contentProject({}, bare, {}, NS), { name: "x", root: bare });
  assert.equal(contentProject({}, undefined).name, "Unknown");
});

test("pathsFromTool Read/Edit/Grep", () => {
  assert.deepEqual(pathsFromTool("Read", { file_path: "C:\\a\\b\\f.txt" }), ["C:/a/b"]);
  assert.deepEqual(pathsFromTool("Edit", { file_path: `${t}/canopy/f.txt` }), [`${t}/canopy`]);
  assert.deepEqual(pathsFromTool("Grep", { path: main }), [main]);
  assert.deepEqual(pathsFromTool("Read", { file_path: "rel/f.txt" }), []);
});

test("pathsFromTool Bash/PowerShell", () => {
  assert.deepEqual(pathsFromTool("Bash", { command: 'cat "C:/Users/joshb/Documents/Library Nook/x.md"' }, { platform: "win32" }), ["C:/Users/joshb/Documents/Library Nook"]);
  assert.deepEqual(pathsFromTool("PowerShell", { command: "Get-Content 'C:\\a b\\c.txt'" }, { platform: "win32" }), ["C:/a b"]);
  assert.deepEqual(pathsFromTool("Bash", { command: "ls /c/Users/joshb/repo" }, { platform: "win32" }), ["C:/Users/joshb/repo"]);
});

test("pathsFromTool on macOS: /Users paths, ~ expansion, no drive-letter rewrite", () => {
  const mac = { platform: "darwin", home: "/Users/josh" };
  assert.deepEqual(pathsFromTool("Read", { file_path: "/Users/josh/Documents/Personal/canopy/server/x.mjs" }, mac), ["/Users/josh/Documents/Personal/canopy/server"]);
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
  assert.equal(contentProject({ [wt]: 1, [scr]: 9 }, scr, {}, o).name, "canopy");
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

test("folders renamed since the chat ran still count toward their project; worktree folders belong to their repo", () => {
  const home = "/Users/sam";
  const gone = "/Users/sam/Documents/Personal/agent-watch-old/server";
  const touch = { [gone]: 5, "/Users/sam/Documents/Personal/agent-watch-old-lanes/board/web": 3 };
  const names = { "agent-watch-old": "Canopy" };
  assert.equal(contentProject(touch, "/Users/sam/Documents/Notes Vault", names, { home, scratch: [] }).name, "Canopy");
  assert.equal(contentProject({}, "/Users/sam/Documents/Personal/agent-watch-old-lanes/qol", names, { home, scratch: [] }).name, "Canopy");
  assert.equal(contentProject({}, "/Users/sam/Documents/Personal/widget-token", {}, { home, scratch: [] }).name, "widget");
});

test("warmRoots fills the cache so repoRoot does no fs calls", async (t) => {
  const { warmRoots } = await import("./contentProject.mjs");
  await warmRoots([wt, `${main}/server`, bare, other]);
  const stat = t.mock.method(fs, "statSync");
  const read = t.mock.method(fs, "readFileSync");
  assert.equal(repoRoot(wt), main);
  assert.equal(repoRoot(`${main}/server`), main);
  assert.equal(repoRoot(other), other);
  assert.equal(repoRoot(bare), null);
  assert.equal(stat.mock.callCount(), 0);
  assert.equal(read.mock.callCount(), 0);
});

test("B258: an unquoted path in a shell command ends at the first space", () => {
  const mac = { platform: "darwin", home: "/Users/fake" };
  assert.deepEqual(pathsFromTool("Bash", { command: "git -C /Users/fake/repo status" }, mac), ["/Users/fake/repo"]);
  assert.deepEqual(pathsFromTool("Bash", { command: "git -C C:/repo status && ls 'C:/a b/c.txt'" }, { platform: "win32" }), ["C:/repo", "C:/a b"]);
});

test("B085: a folder that becomes a repo is found after the cache expires", () => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  try {
    const late = mk(path.join(tmp, "late", "sub"));
    assert.equal(repoRoot(late), null);
    mk(path.join(tmp, "late", ".git"));
    assert.equal(repoRoot(late), null);
    mock.timers.tick(61_000);
    assert.equal(repoRoot(late), fwd(path.join(tmp, "late")));
  } finally { mock.timers.reset(); }
});

test("pathsFromTool ignores path-like text inside a longer word or path", () => {
  const win = { platform: "win32" };
  assert.deepEqual(pathsFromTool("Bash", { command: "cd src/a/x && git -C C:/repo status" }, win), ["C:/repo"]);
  assert.deepEqual(pathsFromTool("Bash", { command: "ls foo/tmp/x /tmp/y" }, { platform: "linux" }), ["/tmp/y"]);
});
