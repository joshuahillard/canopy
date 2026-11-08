import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { makePlatform } from "../platform.mjs";
import { createKeychain } from "./keychain.mjs";

const rec = (platform) => {
  const calls = [];
  const run = async (file, args, opts = {}) => { calls.push({ file, args, stdin: opts.stdin }); return { code: 0, stdout: "val\n", stderr: "" }; };
  return { kc: createKeychain({ platform: makePlatform({ platform, env: {} }), run }), calls };
};

test("mac uses security", async () => {
  const { kc, calls } = rec("darwin");
  await kc.set("svc", "acct", "pw");
  assert.deepEqual(calls[0].args, ["-i"]);
  assert.equal(calls[0].stdin, 'add-generic-password -U -s "svc" -a "acct" -w "pw"\n');
  const quoted = rec("darwin");
  await quoted.kc.set("svc", "acct", 'p"w\\x');
  assert.equal(quoted.calls[0].stdin, 'add-generic-password -U -s "svc" -a "acct" -w "p\\"w\\\\x"\n');
  assert.equal(await kc.get("svc", "acct"), "val");
  assert.equal(await kc.remove("svc", "acct"), true);
  assert.equal(calls[2].args[0], "delete-generic-password");
});

test("linux uses secret-tool with the secret on stdin", async () => {
  const { kc, calls } = rec("linux");
  await kc.set("svc", "acct", "pw");
  assert.equal(calls[0].file, "secret-tool");
  assert.equal(calls[0].stdin, "pw");
  assert.ok(!calls[0].args.includes("pw"));
});

test("windows passes the secret on stdin only", async () => {
  const { kc, calls } = rec("win32");
  await kc.set("svc", "acct", "s3cret-value");
  assert.equal(calls[0].stdin, "s3cret-value");
  assert.ok(!calls[0].args.join(" ").includes("s3cret-value"));
  assert.ok(!Buffer.from(calls[0].args.at(-1), "base64").toString("utf16le").includes("s3cret-value"));
});

test("get returns null and set throws when the tool fails", async () => {
  const kc = createKeychain({ platform: makePlatform({ platform: "linux", env: {} }), run: async () => ({ code: 1, stdout: "", stderr: "" }) });
  assert.equal(await kc.get("a", "b"), null);
  await assert.rejects(kc.set("a", "b", "c"), /keychain/);
});

// Writes a real credential, so a crash before finally leaves one behind; opt in with CANOPY_LIVE_KEYCHAIN=1.
test("live round trip in Credential Manager (Windows only)", { skip: process.platform !== "win32" || process.env.CANOPY_LIVE_KEYCHAIN !== "1" }, async () => {
  const kc = createKeychain();
  const svc = `canopy-test-${crypto.randomBytes(4).toString("hex")}`;
  const secret = "pass word with 'quotes' and é";
  try {
    await kc.set(svc, "acct", secret);
    assert.equal(await kc.get(svc, "acct"), secret);
  } finally { await kc.remove(svc, "acct"); }
  assert.equal(await kc.get(svc, "acct"), null);
});

test("set refuses secrets with line breaks", async () => {
  const k = createKeychain({ platform: { mac: true }, run: async () => ({ code: 0, stdout: "" }) });
  await assert.rejects(k.set("canopy", "x/key", "a\ndelete-keychain"), /line breaks/);
});
