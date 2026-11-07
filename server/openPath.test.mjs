import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { openCommand, openPath } from "./openPath.mjs";

const win = { win: true, mac: false }, mac = { win: false, mac: true };

test("a folder or a viewed file opens; anything else is only shown in its folder", () => {
  assert.deepEqual(openCommand("C:\\a b\\shots", true, win), ["explorer.exe", ['"C:\\a b\\shots"'], "folder"]);
  assert.deepEqual(openCommand("C:\\a b\\pc.PNG", false, win), ["explorer.exe", ['"C:\\a b\\pc.PNG"'], "file"]);
  assert.deepEqual(openCommand("C:\\a b\\setup.exe", false, win), ["explorer.exe", ['/select,"C:\\a b\\setup.exe"'], "revealed"]);
  assert.deepEqual(openCommand("/Users/j/run.sh", false, mac), ["open", ["-R", "/Users/j/run.sh"], "revealed"]);
  assert.deepEqual(openCommand("/Users/j/notes.md", false, mac), ["open", ["/Users/j/notes.md"], "file"]);
});

test("openPath checks the link and the file before opening anything", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-openpath-"));
  try {
    const calls = [];
    const spawn = (cmd, args, opts) => { calls.push([cmd, args, opts.windowsVerbatimArguments]); return { unref() {} }; };
    const shot = path.join(dir, "a shot.png");
    fs.writeFileSync(shot, "x");
    assert.equal(openPath(pathToFileURL(shot).href, { spawn }).opened, "file");
    assert.equal(openPath(pathToFileURL(dir).href, { spawn }).opened, "folder");
    assert.equal(calls.length, 2);
    assert.throws(() => openPath(pathToFileURL(path.join(dir, "missing.png")).href, { spawn }), { status: 404 });
    assert.throws(() => openPath("file://evil.example/share/x.png", { spawn }), { status: 400 });
    assert.throws(() => openPath("https://a.b/x.png", { spawn }), { status: 400 });
    assert.equal(calls.length, 2, "nothing else was opened");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
