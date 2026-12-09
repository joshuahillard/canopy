import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { openPath, pathFromHref } from "./openPath.mjs";
import { makePlatform } from "./platform.mjs";

const win = makePlatform({ platform: "win32", env: {} }), mac = makePlatform({ platform: "darwin", env: {} });

test("a folder or a viewed file opens; anything else is only shown in its folder", () => {
  assert.deepEqual(win.openPathCommand("C:\\a b\\shots", true), ["explorer.exe", ['"C:\\a b\\shots"'], { windowsVerbatimArguments: true }]);
  assert.deepEqual(win.openPathCommand("C:\\a b\\shots\\", true)[1], ['"C:\\a b\\shots"'], "a trailing backslash cannot escape the quote");
  assert.deepEqual(win.openPathCommand("C:\\", true)[1], ['"C:\\."']);
  assert.deepEqual(win.openPathCommand("C:\\a b\\setup.exe", false)[1], ['/select,"C:\\a b\\setup.exe"']);
  assert.deepEqual(mac.openPathCommand("/Users/j/run.sh", false), ["open", ["-R", "/Users/j/run.sh"], {}]);
  assert.deepEqual(mac.openPathCommand("/Users/j/notes.md", true), ["open", ["/Users/j/notes.md"], {}]);
});

test("links that are not a plain path on this PC are refused with 400", () => {
  for (const h of ["https://a.b/x.png", "file://evil.example/share/x.png", "not a link"]) assert.throws(() => pathFromHref(h, win), { status: 400 }, h);
  if (process.platform === "win32") {
    for (const h of ["file:////evil.example/share/x.png", "file:///C:/x/evil.exe:.png", "file:///C:/a%2Fb"]) assert.throws(() => pathFromHref(h, win), { status: 400 }, h);
  }
});

test("openPath opens what exists, and a missing opener is an error, not a crash", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-openpath-"));
  try {
    const calls = [];
    const child = (event) => { const c = new EventEmitter(); c.unref = () => {}; setImmediate(() => c.emit(event, new Error("ENOENT"))); return c; };
    const spawn = (cmd, args) => { calls.push([cmd, args]); return child("spawn"); };
    const shot = path.join(dir, "a shot.png");
    fs.writeFileSync(shot, "x");
    assert.equal((await openPath(pathToFileURL(shot).href, { spawn })).opened, "file");
    assert.equal((await openPath(pathToFileURL(dir).href, { spawn })).opened, "folder");
    assert.equal(calls.length, 2);
    assert.throws(() => openPath(pathToFileURL(path.join(dir, "missing.png")).href, { spawn }), { status: 404 });
    await assert.rejects(openPath(pathToFileURL(shot).href, { spawn: () => child("error") }), { status: 500 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("on macOS a .app folder is revealed, never launched, whatever its case or trailing slash", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-openpath-"));
  try {
    const bundle = path.join(dir, "X.app"), upper = path.join(dir, "Y.APP"), plain = path.join(dir, "plain");
    for (const d of [bundle, upper, plain]) fs.mkdirSync(d);
    const calls = [];
    const spawn = (cmd, args) => { calls.push(args); const c = new EventEmitter(); c.unref = () => {}; setImmediate(() => c.emit("spawn")); return c; };
    const open = async (href) => (await openPath(href, { spawn, plat: mac })).opened;
    assert.equal(await open(pathToFileURL(bundle).href), "revealed");
    assert.equal(await open(pathToFileURL(upper).href), "revealed");
    assert.equal(await open(pathToFileURL(bundle).href + "/"), "revealed");
    assert.equal(await open(pathToFileURL(plain).href), "folder");
    assert.deepEqual(calls.map((a) => a[0]), ["-R", "-R", "-R", calls[3][0]]);
    assert.equal(calls[3].length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("reveal forces open -R, even for a viewed file type or a plain folder", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-openpath-"));
  try {
    const md = path.join(dir, "note.md");
    fs.writeFileSync(md, "x");
    const calls = [];
    const spawn = (cmd, args) => { calls.push([cmd, args]); const c = new EventEmitter(); c.unref = () => {}; setImmediate(() => c.emit("spawn")); return c; };
    assert.equal((await openPath(pathToFileURL(md).href, { spawn, plat: mac })).opened, "file");
    assert.equal((await openPath(pathToFileURL(md).href, { spawn, plat: mac, reveal: true })).opened, "revealed");
    assert.equal((await openPath(pathToFileURL(dir).href, { spawn, plat: mac, reveal: true })).opened, "revealed");
    assert.deepEqual(calls[0][1], [md]);
    assert.deepEqual(calls[1], ["open", ["-R", md]]);
    assert.deepEqual(calls[2][1][0], "-R");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
