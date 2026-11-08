import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAuth, ensure, isLoopback } from "./auth.mjs";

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

test("ensure: two creators end with the same secret and the file is never empty", () => {
  const dir = scratch(), file = path.join(dir, "tok");
  try {
    const seen = [];
    const racing = { ...fs, linkSync: (a, b) => {
      // The other process wins the create between our temp write and our link.
      ensure(file, "theirs");
      seen.push(fs.readFileSync(file, "utf8"));
      return fs.linkSync(a, b);
    } };
    ensure(file, "mine", racing);
    assert.deepEqual(seen, ["theirs"]);
    assert.equal(fs.readFileSync(file, "utf8"), "theirs");
    assert.deepEqual(fs.readdirSync(dir), ["tok"]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("ensure refills an empty file left by an older version", () => {
  const dir = scratch(), file = path.join(dir, "tok");
  try {
    fs.writeFileSync(file, "");
    ensure(file, "fresh");
    assert.equal(fs.readFileSync(file, "utf8"), "fresh");
    assert.deepEqual(fs.readdirSync(dir), ["tok"]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
