import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "./config.mjs";

const file = {
  publicUrl: "https://canopy.example.test",
  oidc: { issuer: "https://idp.example.test", clientId: "canopy", scopes: ["openid"], groupsClaim: "groups" },
  auth: { roleMap: { devs: "member" }, noGroupFallback: false, sessionHours: 8 },
  agents: { claude: { enabled: true, image: "img", credentialsSecret: "sec" }, codex: { enabled: false } },
  sandbox: { maxSessionsPerUser: 3 },
  audit: { retentionDays: 90, includePromptText: false },
  events: { retentionDays: 30 },
};
const env = {
  DATABASE_URL: "postgres://x", CANOPY_BUS_URL: "redis://r", CANOPY_SESSION_SECRET: "s".repeat(32),
  OIDC_CLIENT_SECRET: "c", POD_NAMESPACE: "canopy", CANOPY_TEAM_CONFIG: "/t.json",
};
const load = (e = env, f = file) => loadConfig({ env: e, readFile: () => JSON.stringify(f) });

test("valid config loads", () => {
  const c = load();
  assert.equal(c.port, 8080);
  assert.equal(c.oidc.clientSecret, "c");
  assert.equal(c.sandbox.namespace, "canopy");
});

test("every missing env var is named", () => {
  for (const k of ["DATABASE_URL", "CANOPY_BUS_URL", "CANOPY_SESSION_SECRET", "OIDC_CLIENT_SECRET", "POD_NAMESPACE"]) {
    const e = { ...env };
    delete e[k];
    assert.throws(() => load(e), new RegExp(k));
  }
});

test("every missing file value is named", () => {
  const cases = [["publicUrl", /publicUrl/], ["oidc", /oidc.issuer/], ["auth", /roleMap/], ["audit", /audit.retentionDays/], ["events", /events.retentionDays/]];
  for (const [k, re] of cases) {
    const f = { ...file };
    delete f[k];
    assert.throws(() => load(env, f), re);
  }
  assert.throws(() => load(env, { ...file, oidc: { issuer: file.oidc.issuer } }), /oidc.clientId/);
});

test("invalid values are all listed in one error", () => {
  const f = {
    ...file, publicUrl: "canopy", auth: { roleMap: { a: "root" } }, audit: { retentionDays: 0 },
    agents: { claude: { enabled: true }, grok: {} },
  };
  const e = { ...env, CANOPY_SESSION_SECRET: "short", CANOPY_BUS_URL: "http://r" };
  assert.throws(() => load(e, f), (err) => {
    for (const m of ["publicUrl", "invalid role", "audit.retentionDays", "credentialsSecret", "image", "agents.grok", "at least 32", "redis://"]) {
      assert.match(err.message, new RegExp(m));
    }
    return true;
  });
});

test("unreadable config file is reported", () => {
  assert.throws(() => loadConfig({ env, readFile: () => { throw new Error("ENOENT"); } }), /unreadable/);
});

test("sandbox namespace, issuer and model rules", () => {
  assert.equal(load(env, { ...file, sandbox: { namespace: "boxes" } }).sandbox.namespace, "boxes");
  assert.equal(load(env, { ...file, oidc: { ...file.oidc, issuer: "https://idp.example.test/" } }).oidc.issuer, "https://idp.example.test/");
  const codex = { enabled: true, image: "img", credentialsSecret: "sec" };
  assert.throws(() => load(env, { ...file, agents: { ...file.agents, codex } }), /agents\.codex\.model is required/);
  assert.equal(load(env, { ...file, agents: { ...file.agents, codex: { ...codex, model: "m" } } }).agents.codex.model, "m");
});
