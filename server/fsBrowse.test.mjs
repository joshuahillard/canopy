import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createFsBrowse } from "./fsBrowse.mjs";
import { makePlatform, platform } from "./platform.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-fsb-"));
for (const d of ["Beta", "alpha", ".hidden", "Gamma/inner"]) fs.mkdirSync(path.join(tmp, d), { recursive: true });
fs.writeFileSync(path.join(tmp, "file.txt"), "x");
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("empty path lists home", () => {
  const r = createFsBrowse({ platform: makePlatform({ home: tmp }) }).dirs("");
  assert.equal(r.status, 200);
  assert.equal(r.body.path, path.resolve(tmp));
  assert.equal(r.body.home, tmp);
  assert.deepEqual(r.body.suggestions, [{ name: path.basename(tmp), path: tmp }]);
});

test("empty path starts at ~/Developer when it exists, and suggests it", () => {
  fs.mkdirSync(path.join(tmp, "Developer"));
  const r = createFsBrowse({ platform: makePlatform({ home: tmp }) }).dirs("");
  assert.equal(r.body.path, path.join(tmp, "Developer"));
  assert.deepEqual(r.body.suggestions.map((s) => s.path), [tmp, path.join(tmp, "Developer")]);
  fs.rmdirSync(path.join(tmp, "Developer"));
});

test("lists folders only, skips dotfolders, sorts case-insensitively, gives parent", () => {
  const r = createFsBrowse().dirs(tmp);
  assert.deepEqual(r.body.entries.map((e) => e.name), ["alpha", "Beta", "Gamma"]);
  assert.equal(r.body.entries[0].path, path.join(tmp, "alpha"));
  assert.equal(r.body.parent, path.dirname(path.resolve(tmp)));
  assert.equal(r.body.sep, path.sep);
});

test("missing and non-absolute paths fail with an error", () => {
  const b = createFsBrowse();
  const miss = b.dirs(path.join(tmp, "nope"));
  assert.equal(miss.status, 404);
  assert.ok(miss.body.error);
  assert.equal(b.dirs("relative/dir").status, 400);
  assert.equal(b.dirs(path.join(tmp, "file.txt")).status, 400);
});

test("roots match the current OS", () => {
  const roots = createFsBrowse().dirs(tmp).body.roots;
  if (platform.win) assert.ok(roots.length > 0 && roots.every((r) => /^[A-Z]:\\$/.test(r)));
  else assert.deepEqual(roots, ["/"]);
});

test("POSIX branch: root has no parent and one root", () => {
  const posix = makePlatform({ platform: "darwin", home: "/Users/x" });
  const fake = (name, dir = true) => ({ name, isDirectory: () => dir, isSymbolicLink: () => false });
  const b = createFsBrowse({ platform: posix, stat: () => ({ isDirectory: () => true }), readdir: () => [fake("Users"), fake("a.txt", false), fake(".git")] });
  const r = b.dirs("/");
  assert.deepEqual(r.body.entries, [{ name: "Users", path: "/Users" }]);
  assert.equal(r.body.parent, null);
  assert.deepEqual(r.body.roots, ["/"]);
  assert.equal(r.body.sep, "/");
});

test("Windows branch: drive letters from exists, parent of drive root is null", () => {
  const win = makePlatform({ platform: "win32", home: "C:\\Users\\x" });
  const b = createFsBrowse({ platform: win, exists: (d) => d === "C:\\" || d === "D:\\", stat: () => ({ isDirectory: () => true }), readdir: () => [] });
  const r = b.dirs("C:\\");
  assert.deepEqual(r.body.roots, ["C:\\", "D:\\"]);
  assert.equal(r.body.parent, null);
  assert.equal(r.body.sep, "\\");
});

test("caps the list", () => {
  const many = Array.from({ length: 700 }, (_, i) => ({ name: `d${String(i).padStart(3, "0")}`, isDirectory: () => true, isSymbolicLink: () => false }));
  const r = createFsBrowse({ stat: () => ({ isDirectory: () => true }), readdir: () => many }).dirs(tmp);
  assert.equal(r.body.entries.length, 500);
  assert.equal(r.body.truncated, true);
  assert.equal(createFsBrowse().dirs(tmp).body.truncated, false);
});

test("UNC and device paths are refused before touching the disk", () => {
  const touched = [];
  const b = createFsBrowse({ platform: makePlatform({ home: tmp }), stat: (...a) => { touched.push(a); throw new Error("no"); } });
  for (const bad of ["\\\\10.255.255.1\\x", "//10.255.255.1/x", "\\\\?\\C:\\", "\\\\.\\pipe\\x"]) {
    touched.length = 0;
    assert.equal(b.dirs(bad).status, 400, bad);
    assert.equal(touched.length, 0, bad);
  }
});
