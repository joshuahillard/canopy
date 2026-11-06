import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createLimits } from "./limits.mjs";

const FAKE_CRED = "fake-token-abc123";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-limits-"));
const write = (name, obj) => { const f = path.join(dir, name); fs.writeFileSync(f, JSON.stringify(obj)); return f; };
const claudeJsonPath = write("claude.json", { oauthAccount: { emailAddress: "a@b.c" } });
let n = 0;
const creds = (extra = {}) => write(`creds${n++}.json`, { claudeAiOauth: { accessToken: FAKE_CRED, subscriptionType: "max", expiresAt: 9e15, ...extra } });
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const usage = { five_hour: { utilization: 42, resets_at: "2026-11-02T20:00:00Z" }, seven_day: { utilization: 7.5, resets_at: "2026-11-05T00:00:00Z" } };
const make = (fetch, o = {}) => {
  let t = 1000;
  const l = createLimits({ fetch, credsPath: creds(), claudeJsonPath, keychain: () => null, now: () => t, ...o });
  return { l, tick: (ms) => { t += ms; } };
};

test("parses usage, sends headers, never exposes the token", async () => {
  let seen;
  const { l } = make(async (url, init) => { seen = { url, init }; return reply(200, usage); });
  const r = await l.get();
  assert.equal(r.status, "ok");
  assert.equal(r.plan, "max");
  assert.equal(r.account, "a@b.c");
  assert.deepEqual(r.session, { usedPercent: 42, resetsAt: Date.parse("2026-11-02T20:00:00Z") });
  assert.equal(r.weekly.usedPercent, 7.5);
  assert.ok(!JSON.stringify(r).includes(FAKE_CRED));
  assert.equal(seen.url, "https://api.anthropic.com/api/oauth/usage");
  assert.equal(seen.init.headers.Authorization, `Bearer ${FAKE_CRED}`);
  assert.equal(seen.init.headers["anthropic-beta"], "oauth-2025-04-20");
});

test("status mapping: 401 expired, 403 unavailable, 500 failed, throw failed", async () => {
  const cases = [[async () => reply(401), "expired"], [async () => reply(403), "unavailable"], [async () => reply(500), "failed"], [async () => { throw new Error("net"); }, "failed"]];
  for (const [f, want] of cases) {
    const r = await make(f).l.get();
    assert.equal(r.status, want);
    assert.ok(!JSON.stringify(r).includes(FAKE_CRED));
  }
});

test("past expiresAt is expired without a fetch; missing creds is signed-out", async () => {
  let calls = 0;
  const f = async () => { calls++; return reply(200, usage); };
  assert.equal((await make(f, { credsPath: creds({ expiresAt: 500 }) }).l.get()).status, "expired");
  assert.equal((await make(f, { credsPath: path.join(dir, "nope.json") }).l.get()).status, "signed-out");
  assert.equal(calls, 0);
});

test("cache ttl, refresh floor, and one in-flight request", async () => {
  let calls = 0;
  const { l, tick } = make(async () => { calls++; return reply(200, usage); });
  await Promise.all([l.get(), l.get(), l.get()]);
  assert.equal(calls, 1);
  tick(5_000);
  await l.get();
  assert.equal(calls, 1);
  await l.get({ refresh: true });
  assert.equal(calls, 1, "refresh inside the 10 s floor is served from cache");
  tick(6_000);
  await l.get({ refresh: true });
  assert.equal(calls, 2);
  tick(300_001);
  await l.get();
  assert.equal(calls, 3);
});

test("creds file is not modified", async () => {
  const f = creds();
  const before = fs.readFileSync(f, "utf8");
  await make(async () => reply(200, usage), { credsPath: f }).l.get();
  assert.equal(fs.readFileSync(f, "utf8"), before);
});

test("429 is rate-limited; a transient failure keeps the last good reading", async () => {
  assert.equal((await make(async () => reply(429)).l.get()).status, "rate-limited");
  let code = 200;
  const { l, tick } = make(async () => reply(code, usage));
  const good = await l.get();
  code = 429;
  tick(20_000);
  assert.equal(await l.get({ refresh: true }), good);
  code = 401;
  tick(20_000);
  assert.equal((await l.get({ refresh: true })).status, "expired");
});

test("a Mac with no credentials file reads its sign-in from the Keychain", async () => {
  const keychain = () => ({ claudeAiOauth: { accessToken: FAKE_CRED, subscriptionType: "pro", expiresAt: 9e15 } });
  const l = createLimits({ fetch: async () => reply(200, usage), credsPath: path.join(dir, "missing.json"), claudeJsonPath, keychain, now: () => 1000 });
  const r = await l.get();
  assert.equal(r.status, "ok");
  assert.equal(r.plan, "pro");
  const none = createLimits({ fetch: async () => reply(200, usage), credsPath: path.join(dir, "missing.json"), claudeJsonPath, keychain: () => null, now: () => 1000 });
  assert.equal((await none.get()).status, "signed-out");
});

test("the account name comes from .claude.json in a custom Claude config folder", async () => {
  const custom = fs.mkdtempSync(path.join(os.tmpdir(), "aw-limits-cfg-"));
  fs.writeFileSync(path.join(custom, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "work@x.y" } }));
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = custom;
  try {
    const l = createLimits({ fetch: async () => reply(200, usage), credsPath: creds(), keychain: () => null, now: () => 1000 });
    assert.equal((await l.get()).account, "work@x.y");
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = before;
    fs.rmSync(custom, { recursive: true, force: true });
  }
});
