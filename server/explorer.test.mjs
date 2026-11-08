import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createExplorer } from "./explorer.mjs";

const ex = createExplorer();
const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), "explorer-"));
const rm = (d) => fs.rmSync(d, { recursive: true, force: true });

test("list puts folders first, sorted, and skips .git and node_modules", () => {
  const d = mk();
  try {
    for (const n of ["b.txt", "a.txt", "z", ".git", "node_modules", "m"]) {
      if (n.includes(".txt")) fs.writeFileSync(path.join(d, n), "x"); else fs.mkdirSync(path.join(d, n));
    }
    assert.deepEqual(ex.list(d, "").entries, [
      { name: "m", dir: true }, { name: "z", dir: true }, { name: "a.txt", dir: false }, { name: "b.txt", dir: false },
    ]);
  } finally { rm(d); }
});

test("traversal, absolute and NUL paths are rejected", () => {
  const d = mk();
  try {
    for (const p of ["../", "a/../../x", path.resolve(d, ".."), "a\0b"]) assert.throws(() => ex.list(d, p), { status: 400 });
    assert.throws(() => ex.create(d, "../evil.txt", false), { status: 400 });
  } finally { rm(d); }
});

test("symlink escape is rejected", (t) => {
  const d = mk(), outside = mk();
  try {
    try { fs.symlinkSync(outside, path.join(d, "link"), "junction"); } catch { return t.skip("symlinks not allowed"); }
    assert.throws(() => ex.list(d, "link"), { status: 400 });
    assert.throws(() => ex.create(d, "link/x.txt", false), { status: 400 });
  } finally { rm(d); rm(outside); }
});

test("create file and folder, and 409 when they exist", () => {
  const d = mk();
  try {
    ex.create(d, "n.txt", false);
    ex.create(d, "sub", true);
    ex.create(d, "sub/in.txt", false);
    assert.equal(fs.readFileSync(path.join(d, "n.txt"), "utf8"), "");
    assert.ok(fs.statSync(path.join(d, "sub")).isDirectory());
    assert.throws(() => ex.create(d, "n.txt", false), { status: 409 });
    assert.throws(() => ex.create(d, "sub", true), { status: 409 });
  } finally { rm(d); }
});

test("B260: a linked folder inside the root lists as a folder; one pointing outside does not", (t) => {
  const d = mk(), outside = mk();
  try {
    fs.mkdirSync(path.join(d, "real"));
    try { fs.symlinkSync(path.join(d, "real"), path.join(d, "link"), "junction"); fs.symlinkSync(outside, path.join(d, "away"), "junction"); } catch { return t.skip("symlinks not allowed"); }
    const by = Object.fromEntries(ex.list(d, "").entries.map((e) => [e.name, e.dir]));
    assert.deepEqual(by, { link: true, real: true, away: false });
    assert.deepEqual(ex.list(d, "link").entries, []);
  } finally { rm(d); rm(outside); }
});

test("a name starting with two dots is inside the folder, a parent hop is not", () => {
  const d = mk();
  try {
    ex.create(d, "..a", false);
    assert.ok(fs.existsSync(path.join(d, "..a")));
    assert.throws(() => ex.create(d, "../x", false), { status: 400 });
  } finally { rm(d); }
});
