import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAuth, isLoopback } from "./auth.mjs";

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), "canopy-token-scratch-"));

test("creates secrets once and never overwrites", () => {
  const dir = scratch();
  try {
    const a = createAuth(dir);
    const token = a.accessToken();
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.match(fs.readFileSync(a.headerFile, "utf8"), /^X-Canopy-Hook-Token: [A-Za-z0-9_-]{43}\n$/);
    assert.equal(createAuth(dir).accessToken(), token);
    assert.ok(a.isAccess(token));
    assert.ok(!a.isAccess(token + "x"));
    assert.ok(!a.isAccess(undefined));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("loopback check", () => {
  for (const a of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) assert.ok(isLoopback(a));
  assert.ok(!isLoopback("10.0.0.5"));
});
