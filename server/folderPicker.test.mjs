import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pickFolder } from "./folderPicker.mjs";

const fake = (outs) => {
  const calls = [];
  const exec = (file, args, opts, cb) => { calls.push({ file, args, env: opts.env }); const o = outs.shift(); setImmediate(() => (o instanceof Error ? cb(o) : cb(null, o))); };
  return { calls, exec };
};

test("macOS: passes the start folder as an argument and trims the trailing slash", async () => {
  const f = fake(["/Users/josh/repo/\n"]);
  assert.deepEqual(await pickFolder(os.tmpdir(), { platform: "darwin", exec: f.exec }), { path: "/Users/josh/repo" });
  assert.equal(f.calls[0].file, "osascript");
  assert.equal(f.calls[0].args.at(-1), os.tmpdir());
  assert.ok(!f.calls[0].args.slice(0, -1).some((a) => a.includes(os.tmpdir())));
  assert.equal((await pickFolder("/no/such/dir", { platform: "darwin", exec: fake([""]).exec })).path, null);
});

test("Windows: tries pwsh, falls back to powershell.exe, keeps a drive root", async () => {
  const f = fake([Object.assign(new Error("missing"), { code: "ENOENT" }), "C:\\"]);
  assert.deepEqual(await pickFolder("", { platform: "win32", exec: f.exec }), { path: "C:\\" });
  assert.deepEqual(f.calls.map((c) => c.file), ["pwsh", "powershell.exe"]);
  assert.equal(f.calls[1].env.CANOPY_PICK_START, fs.existsSync(path.join(os.homedir(), "Developer")) ? path.join(os.homedir(), "Developer") : os.homedir());
});

test("one window at a time; no window on other platforms", async () => {
  let release;
  const slow = (file, args, opts, cb) => { release = () => cb(null, "/a"); };
  const first = pickFolder("", { platform: "darwin", exec: slow });
  await assert.rejects(pickFolder("", { platform: "darwin", exec: slow }), { status: 409 });
  release();
  assert.equal((await first).path, "/a");
  await assert.rejects(pickFolder("", { platform: "linux" }), { status: 501 });
});
