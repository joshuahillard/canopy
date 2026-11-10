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
  const l = createLimits({ claudeAccounts: () => [], fetch, credsPath: creds(), claudeJsonPath, keychain: () => null, now: () => t, ...o });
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
  const l = createLimits({ claudeAccounts: () => [], fetch: async () => reply(200, usage), credsPath: path.join(dir, "missing.json"), claudeJsonPath, keychain, now: () => 1000 });
  const r = await l.get();
  assert.equal(r.status, "ok");
  assert.equal(r.plan, "pro");
  const none = createLimits({ claudeAccounts: () => [], fetch: async () => reply(200, usage), credsPath: path.join(dir, "missing.json"), claudeJsonPath, keychain: () => null, now: () => 1000 });
  assert.equal((await none.get()).status, "signed-out");
});

test("the account name comes from .claude.json in a custom Claude config folder", async () => {
  const custom = fs.mkdtempSync(path.join(os.tmpdir(), "aw-limits-cfg-"));
  fs.writeFileSync(path.join(custom, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "work@x.y" } }));
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = custom;
  try {
    const l = createLimits({ claudeAccounts: () => [], fetch: async () => reply(200, usage), credsPath: creds(), keychain: () => null, now: () => 1000 });
    assert.equal((await l.get()).account, "work@x.y");
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = before;
    fs.rmSync(custom, { recursive: true, force: true });
  }
});

test("an extra Claude account reads its own home; an unknown account is unavailable", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "aw-limits-extra-"));
  fs.writeFileSync(path.join(home, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "extra-token", subscriptionType: "pro", expiresAt: 9e15 } }));
  fs.writeFileSync(path.join(home, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "extra@x.y" } }));
  let sent;
  const envOf = (id) => { if (id !== "claude-abc123") throw new Error("gone"); return { CLAUDE_CONFIG_DIR: home }; };
  const { l } = make(async (_u, init) => { sent = init.headers.Authorization; return reply(200, usage); }, { envOf });
  const r = await l.get({ account: "claude-abc123" });
  assert.equal(sent, "Bearer extra-token");
  assert.equal(r.account, "extra@x.y");
  assert.equal(r.plan, "pro");
  assert.equal(r.provider, "claude");
  assert.equal(r.auth, null);
  assert.equal((await l.get()).account, "a@b.c", "default account is cached separately");
  assert.equal((await l.get({ account: "claude-ffffff" })).status, "unavailable");
  fs.rmSync(home, { recursive: true, force: true });
});

test("an extra Claude account on a Mac falls back to its hashed Keychain service", async () => {
  const home = path.join(dir, "no-such-home");
  let service;
  const keychain = (s) => { service = s; return null; };
  const { l } = make(async () => reply(200, usage), { keychain, envOf: () => ({ CLAUDE_CONFIG_DIR: home }) });
  assert.equal((await l.get({ account: "claude-abc123" })).status, "signed-out");
  assert.match(service, /^Claude Code-credentials-[0-9a-f]{8}$/);
});

const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
const codexHome = (auth, rollout) => {
  const home = fs.mkdtempSync(path.join(SCRATCH, "codex-"));
  if (auth) fs.writeFileSync(path.join(home, "auth.json"), JSON.stringify(auth));
  if (rollout) {
    const d = path.join(home, "sessions", "2026", "11", "05");
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "rollout-1.jsonl"), rollout.map((e) => JSON.stringify(e)).join("\n") + "\n");
  }
  return home;
};
const chatgpt = { tokens: { id_token: jwt({ email: "c@x.y", "https://api.openai.com/auth": { chatgpt_plan_type: "plus" } }) } };
const SCRATCH = "/tmp/agent-scratch/canopy-batch/lane4-scratch";
fs.mkdirSync(SCRATCH, { recursive: true });

test("codex reads plan and email from auth.json and the windows from the newest rollout", async () => {
  const home = codexHome(chatgpt, [
    { timestamp: "2026-11-05T10:00:00Z", payload: { type: "token_count", rate_limits: { primary: { used_percent: 1, resets_at: 1 }, secondary: null } } },
    { timestamp: "2026-11-05T10:01:00Z", payload: { type: "token_count", info: { rate_limits: { primary: { used_percent: 30, resets_at: 1790000000 }, secondary: { used_percent: 12.5, resets_in_seconds: 3600 } } } } },
    { timestamp: "2026-11-05T10:02:00Z", payload: { type: "other" } },
  ]);
  try {
    const r = await make(async () => { throw new Error("no network"); }, { codexHome: () => home, envOf: () => ({}) }).l.get({ account: "codex" });
    assert.equal(r.status, "ok");
    assert.equal(r.provider, "codex");
    assert.equal(r.auth, "ChatGPT");
    assert.equal(r.plan, "plus");
    assert.equal(r.account, "c@x.y");
    assert.deepEqual(r.session, { usedPercent: 30, resetsAt: 1790000000_000 });
    assert.deepEqual(r.weekly, { usedPercent: 12.5, resetsAt: Date.parse("2026-11-05T10:01:00Z") + 3_600_000 });
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test("codex without rollouts is unavailable but keeps plan and email; no auth.json is signed-out; env home wins", async () => {
  const home = codexHome(chatgpt);
  const empty = codexHome(null);
  try {
    const r = await make(async () => reply(200, usage), { codexHome: () => empty, envOf: () => ({ CODEX_HOME: home }) }).l.get({ account: "codex-abc123" });
    assert.deepEqual([r.status, r.plan, r.account, r.auth], ["unavailable", "plus", "c@x.y", "ChatGPT"]);
    const s = await make(async () => reply(200, usage), { codexHome: () => empty, envOf: () => ({}) }).l.get({ account: "codex" });
    assert.deepEqual([s.status, s.provider], ["signed-out", "codex"]);
  } finally { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(empty, { recursive: true, force: true }); }
});

test("codex API key login is labelled API key", async () => {
  const home = codexHome({ OPENAI_API_KEY: "sk-fake" });
  try {
    const r = await make(async () => reply(200, usage), { codexHome: () => home, envOf: () => ({}) }).l.get({ account: "codex" });
    assert.equal(r.auth, "API key");
    assert.ok(!JSON.stringify(r).includes("sk-fake"));
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test("null resets_at gives resetsAt null, not 0", async () => {
  const r = await make(async () => reply(200, { five_hour: { utilization: 0, resets_at: null }, seven_day: usage.seven_day })).l.get();
  assert.equal(r.session.resetsAt, null);
});

test("credentials with expiresAt null still call the API", async () => {
  let called = false;
  const { l } = make(async () => { called = true; return reply(200, usage); }, { credsPath: creds({ expiresAt: null }) });
  const r = await l.get();
  assert.equal(r.status, "ok");
  assert.ok(called);
});

test("unknown account values never add cache entries", async () => {
  let calls = 0;
  const envOf = (id) => { if (id !== "claude-abc123") throw new Error("gone"); return {}; };
  const { l } = make(async () => { calls++; return reply(200, usage); }, { envOf });
  for (let i = 0; i < 1000; i++) assert.equal((await l.get({ account: `claude-x${i}` })).status, "unavailable");
  assert.equal(calls, 0);
  assert.equal(l.size, 0);
  await l.get({ account: "claude-abc123" });
  assert.equal(l.size, 1);
});

test("with no default sign-in, usage falls back to a Canopy Claude account that is signed in", async () => {
  const home = fs.mkdtempSync(path.join(dir, "acct-"));
  fs.writeFileSync(path.join(home, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: FAKE_CRED, subscriptionType: "team", expiresAt: 9e15 } }));
  fs.writeFileSync(path.join(home, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "work@example.com" } }));
  const l = createLimits({
    fetch: async () => reply(200, usage), credsPath: path.join(dir, "missing.json"), claudeJsonPath, keychain: () => null, now: () => 1000,
    claudeAccounts: () => ["claude-000000", "claude-abc123"],
    envOf: (id) => ({ CLAUDE_CONFIG_DIR: id === "claude-abc123" ? home : path.join(dir, "nowhere") }),
  });
  const r = await l.get();
  assert.equal(r.status, "ok");
  assert.equal(r.plan, "team");
  assert.equal(r.account, "work@example.com");
});
