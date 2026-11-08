import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(root, "pair-remote.ps1"), "utf8");
const payload = source.match(/\$remoteScript = @'\r?\n([\s\S]*?)\r?\n'@/)?.[1];
const shell = process.platform === "win32" ? "powershell.exe" : "pwsh";
const pwsh = spawnSync(shell, ["-NoProfile", "-Command", "1"], { encoding: "utf8" }).error ? null : shell;

test("pairing payload selects the configured root and backs up and syncs existing default headers", { skip: pwsh ? false : "pwsh unavailable" }, () => {
  assert.ok(payload, "remote PowerShell payload exists");
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pair-remote-test-"));
  try {
    const localAppData = path.join(scratch, "Local");
    const canopy = path.join(localAppData, "CanopyData");
    const legacy = path.join(localAppData, "AgentWatch");
    fs.mkdirSync(canopy, { recursive: true });
    fs.mkdirSync(legacy, { recursive: true });
    fs.writeFileSync(path.join(canopy, "hook-header"), "old canonical\n");
    fs.writeFileSync(path.join(legacy, "hook-header"), "old legacy\n");
    const cases = [
      [{}, canopy],
      [{}, legacy, true],
      [{ CANOPY_DATA_ROOT: path.join(scratch, "data-override") }, path.join(scratch, "data-override")],
      [{ CANOPY_SECRETS_DIR: path.join(scratch, "secrets-override"), CANOPY_DATA_ROOT: path.join(scratch, "ignored") }, path.join(scratch, "secrets-override")],
    ];
    for (const [overrides, expected, legacyOnly] of cases) {
      if (legacyOnly) fs.rmSync(canopy, { recursive: true, force: true });
      const token = "X-Canopy-Hook-Token: test-secret\n";
      const scriptFile = path.join(scratch, "payload.ps1");
      fs.writeFileSync(scriptFile, payload);
      const result = spawnSync(pwsh, ["-NoProfile", "-File", scriptFile], {
        encoding: "utf8",
        input: Buffer.from(token).toString("base64") + "\n",
        env: { ...process.env, LOCALAPPDATA: localAppData, CANOPY_DATA_ROOT: "", CANOPY_SECRETS_DIR: "", ...overrides },
      });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout.trim(), expected);
      assert.doesNotMatch(result.stdout + result.stderr, /test-secret/);
      for (const dir of [expected, ...(fs.existsSync(canopy) ? [canopy] : []), legacy]) {
        assert.equal(fs.readFileSync(path.join(dir, "hook-header"), "utf8"), token);
        assert.ok(fs.readdirSync(dir).some((name) => name.startsWith("hook-header.bak-")) || dir === expected && (overrides.CANOPY_DATA_ROOT || overrides.CANOPY_SECRETS_DIR));
      }
    }
  } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
});
