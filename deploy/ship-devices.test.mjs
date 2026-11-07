import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { deviceScript, targets } from "./ship-devices.mjs";

test("targets: this PC plus every machine with an ssh target, by its ssh host", () => {
  assert.deepEqual(targets({ machines: [{ name: "MAIN-PC", local: true, ssh: "joshb@main-pc" }, { name: "STREAM-PC", ssh: "josh@STREAM-PC" }, { name: "LAPTOP" }] }), [
    { name: "MAIN-PC", local: true, ssh: "main-pc" },
    { name: "STREAM-PC", local: false, ssh: "stream-pc" },
  ]);
});

test("device script installs silently, relaunches in the signed-in session, and reports JSON", () => {
  const s = deviceScript("0.3.14", "Canopy_0.3.14_x64-setup.exe");
  assert.match(s, /-ArgumentList '\/S' -Wait/);
  assert.match(s, /\/it \/f/);
  assert.match(s, /conhost\.exe --headless powershell/, "the screenshot task runs headless");
  assert.match(s, /ConvertTo-Json -Compress\n$/);
  assert.doesNotMatch(s, /taskkill|\/IM /i, "never stops processes by image name");
  assert.equal(deviceScript("1.0.0", "C:/it's/a.exe").includes("'C:/it''s/a.exe'"), true, "quotes are escaped for PowerShell");
});

test("device script parses as PowerShell", { skip: process.platform !== "win32" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-ship-test-"));
  try {
    const file = path.join(dir, "s.ps1");
    fs.writeFileSync(file, "\ufeff" + deviceScript("0.3.14", "C:/tmp/a.exe"));
    const out = execFileSync("powershell.exe", ["-NoProfile", "-Command", `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${file}', [ref]$null, [ref]$e); $e.Count`], { encoding: "utf8" }).trim();
    assert.equal(out, "0");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
