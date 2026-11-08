import test from "node:test";
import assert from "node:assert/strict";
import { roleFor, can } from "./roles.mjs";

const map = { a: "admin", m: "member", v: "viewer", o: "owner" };

test("highest mapped role wins", () => {
  assert.equal(roleFor(["m", "a", "x"], map), "admin");
  assert.equal(roleFor(["v", "o"], map), "owner");
});

test("groups claim may be a string; non-strings are ignored", () => {
  assert.equal(roleFor("m", map), "member");
  assert.equal(roleFor([1, null, {}, "v"], map), "viewer");
  assert.equal(roleFor(undefined, map), null);
});

test("unmapped groups give no role, or viewer with fallback", () => {
  assert.equal(roleFor(["zzz"], map), null);
  assert.equal(roleFor(["zzz"], map, true), "viewer");
  assert.equal(roleFor(["__proto__", "constructor"], map), null);
});

test("permissions match the role table", () => {
  assert.equal(can("member", "startSession"), true);
  assert.equal(can("viewer", "startSession"), false);
  assert.equal(can("member", "readAudit"), false);
  assert.equal(can("admin", "readAllSessions"), true);
  assert.equal(can(null, "startSession"), false);
});
