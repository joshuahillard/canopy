import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createConnectors, validate } from "./index.mjs";
import { makePlatform } from "../platform.mjs";

const linux = makePlatform({ platform: "linux", env: {} });

const good = (id, statusSrc = "") => `export default { id: "${id}", name: "N", icon: "x", group: "Tools", auth: "token",
  fields: [{ key: "t", label: "T", type: "secret" }],
  status: ${statusSrc || 'async (ctx) => ({ installed: true, signedIn: !!(await ctx.secrets.get("t")), detail: "d" })'},
  async signIn(ctx, input) { if (input.t === "bad") throw new Error("bad token"); await ctx.secrets.set("t", input.t); },
  async signOut(ctx) { await ctx.secrets.remove("t"); },
  actions: { look: { kind: "read", label: "Look", run: async (ctx, a) => ({ a }) }, change: { kind: "write", label: "Change", run: async () => ({ done: true }) } } };`;

function setup() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-conn-scratch-"));
  const mk = (dir, id, src) => { fs.mkdirSync(path.join(tmp, dir, id), { recursive: true }); fs.writeFileSync(path.join(tmp, dir, id, "index.mjs"), src); };
  return { tmp, mk, cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}

const store = new Map();
const secrets = {
  get: async (s, a) => store.get(`${s}/${a}`) ?? null,
  set: async (s, a, v) => void store.set(`${s}/${a}`, v),
  remove: async (s, a) => store.delete(`${s}/${a}`),
};

function call(h, method, url, body, local) {
  return new Promise((resolve) => {
    const json = (_res, code, obj) => resolve({ code, body: obj });
    const handled = h.handle({ method, body }, {}, new URL(url, "http://x"), { json, local, readBody: (req, _r, cb) => cb(req.body ?? {}) });
    if (!handled) resolve({ handled: false });
  });
}

test("loader reads dirs and extraDir, skips bad connectors with errors", async () => {
  const t = setup();
  t.mk("a", "alpha", good("alpha"));
  t.mk("a", "broken", "export default { id: 'broken' };");
  t.mk("a", "throws", "throw new Error('boom');");
  t.mk("a", "zdupe", good("alpha"));
  t.mk("b", "beta", good("beta"));
  const c = createConnectors({ dirs: [path.join(t.tmp, "a")], extraDir: path.join(t.tmp, "b"), secrets, platform: linux });
  await c.loaded;
  assert.deepEqual([...c.connectors.keys()].sort(), ["alpha", "beta"]);
  assert.equal(c.errors.length, 3);
  await createConnectors({ dirs: [], extraDir: path.join(t.tmp, "missing") }).loaded;
  t.cleanup();
});

test("validate rejects bad shapes", () => {
  assert.match(validate({}), /id/);
  assert.match(validate({ id: "a", name: "n", icon: "i", group: "g", auth: "nope", fields: [], status() {}, signIn() {}, signOut() {}, actions: {} }), /auth/);
});

test("the shipped connectors all load", async () => {
  const c = createConnectors({ secrets });
  await c.loaded;
  assert.deepEqual([...c.connectors.keys()].sort(), ["antigravity", "claude", "codex", "cursor", "github", "google", "granola", "grok", "linear", "vault", "zendesk"]);
  assert.deepEqual(c.errors, []);
});

test("routes: list, signin pending then done, signout, actions", async () => {
  const t = setup();
  t.mk("a", "alpha", good("alpha"));
  const c = createConnectors({ dirs: [path.join(t.tmp, "a")], secrets, platform: linux });
  assert.equal((await call(c, "GET", "/api/other")).handled, false);

  let r = await call(c, "GET", "/api/connectors");
  assert.equal(r.code, 200);
  assert.equal(r.body[0].status.signedIn, false);
  assert.deepEqual(r.body[0].actions.map((a) => a.name), ["look", "change"]);

  r = await call(c, "POST", "/api/connectors/alpha/signin", { t: "tok" });
  assert.deepEqual([r.code, r.body], [202, { pending: true }]);
  await c.pending("alpha");
  r = await call(c, "GET", "/api/connectors");
  assert.equal(r.body[0].status.signedIn, true);
  assert.equal(r.body[0].status.pending, false);
  assert.equal(store.get("canopy/alpha/t"), "tok");

  r = await call(c, "POST", "/api/connectors/alpha/signout", {});
  assert.deepEqual(r.body, { ok: true });
  assert.equal((await call(c, "GET", "/api/connectors")).body[0].status.signedIn, false);

  await call(c, "POST", "/api/connectors/alpha/signin", { t: "bad" });
  await c.pending("alpha");
  assert.equal((await call(c, "GET", "/api/connectors")).body[0].status.error, "bad token");

  r = await call(c, "POST", "/api/connectors/alpha/actions/look", { x: 1 });
  assert.deepEqual(r.body, { a: { x: 1 } });
  assert.equal((await call(c, "POST", "/api/connectors/alpha/actions/change", {})).code, 400);
  assert.deepEqual((await call(c, "POST", "/api/connectors/alpha/actions/change", { confirm: true })).body, { done: true });
  assert.equal((await call(c, "POST", "/api/connectors/alpha/actions/nope", {})).code, 404);
  assert.equal((await call(c, "POST", "/api/connectors/zzz/signin", {})).code, 404);
  t.cleanup();
});

test("status is cached for 30 s and refresh=1 bypasses it", async () => {
  const t = setup();
  t.mk("a", "alpha", good("alpha", "async () => { globalThis.__connN = (globalThis.__connN ?? 0) + 1; return { installed: true, signedIn: false, detail: '' }; }"));
  const c = createConnectors({ dirs: [path.join(t.tmp, "a")], secrets });
  globalThis.__connN = 0;
  await call(c, "GET", "/api/connectors");
  await call(c, "GET", "/api/connectors");
  assert.equal(globalThis.__connN, 1);
  await call(c, "GET", "/api/connectors?refresh=1");
  assert.equal(globalThis.__connN, 2);
  t.cleanup();
});

test("concurrent list calls share one status check", async () => {
  const t = setup();
  t.mk("a", "slow", good("slow", 'async () => { globalThis.__slowCalls = (globalThis.__slowCalls ?? 0) + 1; await new Promise((r) => setTimeout(r, 50)); return { installed: true, signedIn: true, detail: "" }; }'));
  const c = createConnectors({ dirs: [path.join(t.tmp, "a")], secrets, platform: linux });
  await Promise.all([c.list(), c.list(), c.list()]);
  assert.equal(globalThis.__slowCalls, 1);
  t.cleanup();
});

test("a failed status check is shown once and checked again on the next call", async () => {
  const t = setup();
  t.mk("a", "flaky", good("flaky", 'async () => { globalThis.__flaky = (globalThis.__flaky ?? 0) + 1; return globalThis.__flaky === 1 ? { installed: true, signedIn: false, detail: "Could not check (timed out)", failed: true } : { installed: true, signedIn: true, detail: "ok" }; }'));
  const c = createConnectors({ dirs: [path.join(t.tmp, "a")], secrets, platform: linux });
  const first = (await c.list())[0].status;
  assert.equal(first.detail, "Could not check (timed out)");
  assert.equal("failed" in first, false);
  await c.list(); // serves the failed value while the recheck runs
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await c.list())[0].status.signedIn, true);
  t.cleanup();
});

test("status.prompt shows while sign-in is pending and clears after", async () => {
  const t = setup();
  t.mk("a", "alpha", good("alpha").replace('async signIn(ctx, input) {', 'async signIn(ctx, input) { ctx.progress({ code: "ABCD-1234", url: "u" }); await new Promise((r) => setTimeout(r, 50));'));
  const c = createConnectors({ dirs: [path.join(t.tmp, "a")], secrets, platform: linux });
  await call(c, "POST", "/api/connectors/alpha/signin", { t: "tok" });
  let r = await call(c, "GET", "/api/connectors?refresh=1");
  assert.deepEqual(r.body[0].status.prompt, { code: "ABCD-1234", url: "u" });
  await c.pending("alpha");
  r = await call(c, "GET", "/api/connectors");
  assert.equal(r.body[0].status.prompt, null);
  t.cleanup();
});

test("env() holds a connector's secrets by env name, updated on sign-in and sign-out", async () => {
  const t = setup();
  t.mk("d", "envc", good("envc").replace('auth: "token",', 'auth: "token", env: { ENVC_KEY: "t" },'));
  const c = createConnectors({ dirs: [path.join(t.tmp, "d")], platform: linux, secrets });
  await c.loaded;
  assert.deepEqual(c.env(), {});
  c.signIn("envc", { t: "s3cret" });
  await c.pending("envc");
  assert.deepEqual(c.env(), { ENVC_KEY: "s3cret" });
  await c.signOut("envc");
  assert.deepEqual(c.env(), {});
  t.cleanup();
});

test("a perDevice connector keeps a separate key and env for each device", async () => {
  const t = setup();
  t.mk("d", "devc", good("devc").replace('auth: "token",', 'auth: "token", perDevice: true, env: { DEVC_KEY: "t" },'));
  const c = createConnectors({ dirs: [path.join(t.tmp, "d")], platform: linux, secrets });
  await c.loaded;
  c.signIn("devc", { t: "mine" }, "local");
  await c.pending("devc");
  c.signIn("devc", { t: "theirs" }, "abc");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(store.get("canopy/devc/t"), "mine");
  assert.equal(store.get("canopy/devc@abc/t"), "theirs");
  assert.deepEqual(c.env("local"), { DEVC_KEY: "mine" });
  assert.deepEqual(c.env("abc"), { DEVC_KEY: "theirs" });
  assert.deepEqual(c.env("other"), { DEVC_KEY: undefined });
  const [other] = await c.list(true, "other");
  assert.equal(other.status.signedIn, false);
  assert.equal(other.perDevice, true);
  assert.equal((await c.list(true, "abc"))[0].status.signedIn, true);
  await c.signOut("devc", undefined, "abc");
  assert.deepEqual(c.env("abc"), { DEVC_KEY: undefined });
  assert.deepEqual(c.env("local"), { DEVC_KEY: "mine" });
  t.cleanup();
});

test("B255: ready(device) loads a device's saved key before its first chat", async () => {
  const t = setup();
  t.mk("d", "devr", good("devr").replace('auth: "token",', 'auth: "token", perDevice: true, env: { DEVR_KEY: "t" },'));
  store.set("canopy/devr@dev9/t", "saved");
  const c = createConnectors({ dirs: [path.join(t.tmp, "d")], platform: linux, secrets });
  await c.loaded;
  assert.deepEqual(c.env("dev9"), { DEVR_KEY: undefined });
  await c.ready("dev9");
  assert.deepEqual(c.env("dev9"), { DEVR_KEY: "saved" });
  store.delete("canopy/devr@dev9/t");
  t.cleanup();
});

test("list does not wait for slow secret reads", async () => {
  const t = setup();
  t.mk("a", "slow", good("slow", "async () => ({ installed: true, signedIn: true, detail: \"d\" })").replace("auth: \"token\",", "auth: \"token\", env: { SLOW_T: \"t\" },"));
  const h = createConnectors({ dirs: [path.join(t.tmp, "a")], platform: linux, secrets: { ...secrets, get: () => new Promise(() => {}) }, exists: () => false });
  const r = await Promise.race([h.list(), new Promise((res) => setTimeout(() => res("slow"), 1500))]);
  assert.notEqual(r, "slow");
  assert.equal(r.length, 1);
  t.cleanup();
});

test("removing the default account is refused before it signs out", async () => {
  const t = setup();
  t.mk("d", "defc", good("defc"));
  const accounts = { list: (id) => [{ id, name: "Default", default: true }], multi: () => false, connectorOf: (id) => id, env: () => ({}), remove: () => { throw Object.assign(new Error("The default account cannot be removed."), { status: 400 }); } };
  const c = createConnectors({ dirs: [path.join(t.tmp, "d")], platform: linux, secrets, accounts });
  await c.loaded;
  c.signIn("defc", { t: "keep" });
  await c.pending("defc");
  const r = await call(c, "DELETE", "/api/connectors/defc/accounts/defc");
  assert.equal(r.code, 400);
  assert.equal(store.get("canopy/defc/t"), "keep");
  t.cleanup();
});

test("status passes configured: false through so Health can skip a connector nobody set up", async () => {
  const t = setup();
  t.mk("d", "unset", good("unset", 'async () => ({ installed: true, signedIn: false, configured: false, detail: "d" })'));
  const c = createConnectors({ dirs: [path.join(t.tmp, "d")], platform: linux, secrets });
  const [v] = await c.list(true);
  assert.equal(v.status.configured, false);
  t.cleanup();
});

test("status check started before signIn completes does not repopulate the cache", async () => {
  const t = setup();
  let release; const gate = new Promise((r) => { release = r; });
  let first = true;
  t.mk("s", "stat", good("stat", `async (ctx) => { const v = await ctx.secrets.get("t"); if (globalThis.__gate) { const g = globalThis.__gate; globalThis.__gate = null; await g; } return { installed: true, signedIn: !!v, detail: "d" }; }`));
  const c = createConnectors({ dirs: [path.join(t.tmp, "s")], platform: linux, secrets });
  await c.loaded;
  store.delete("canopy/stat/t");
  globalThis.__gate = gate;
  const stale = call(c, "GET", "/api/connectors?refresh=1");
  await new Promise((r) => setTimeout(r, 20));
  c.signIn("stat", { t: "tok" });
  await c.pending("stat");
  await c.signOut("stat");
  await c.signIn("stat", { t: "tok" });
  await c.pending("stat");
  release();
  await stale;
  await new Promise((r) => setTimeout(r, 20));
  const r = await call(c, "GET", "/api/connectors");
  assert.equal(r.body[0].status.signedIn, true);
  t.cleanup();
  void first;
});

test("env() is empty after signOut even if an earlier syncEnv resolves late", async () => {
  const t = setup();
  t.mk("d", "late", good("late").replace('auth: "token",', 'auth: "token", env: { LATE_KEY: "t" },'));
  let hold = null;
  let armed = 0;
  const slow = { ...secrets, get: async (s, a) => { const v = store.get(`${s}/${a}`) ?? null; if (hold && armed++ === 1) await hold; return v; } };
  const c = createConnectors({ dirs: [path.join(t.tmp, "d")], platform: linux, secrets: slow });
  await c.loaded;
  store.set("canopy/late/t", "k");
  let release; hold = new Promise((r) => { release = r; }); armed = 0;
  const older = call(c, "GET", "/api/connectors?refresh=1");
  await new Promise((r) => setTimeout(r, 20));
  const held = hold; hold = null;
  await c.signOut("late");
  release();
  await older;
  await held;
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(c.env(), {});
  t.cleanup();
});

test("a failed keychain read keeps the previous env value", async () => {
  const t = setup();
  t.mk("d", "flaky", good("flaky").replace('auth: "token",', 'auth: "token", env: { FLAKY_KEY: "t" },'));
  let fail = false, n = 0;
  const flaky = { ...secrets, get: async (s, a) => { if (fail && a.endsWith("/t") && n++ === 1) throw new Error("locked"); return store.get(`${s}/${a}`) ?? null; } };
  const c = createConnectors({ dirs: [path.join(t.tmp, "d")], platform: linux, secrets: flaky });
  await c.loaded;
  c.signIn("flaky", { t: "keep" });
  await c.pending("flaky");
  assert.deepEqual(c.env(), { FLAKY_KEY: "keep" });
  fail = true; n = 0;
  await call(c, "GET", "/api/connectors?refresh=1");
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(c.env(), { FLAKY_KEY: "keep" });
  t.cleanup();
});

test("validate checks inbox, details and events against actions; view and ctx expose them", async () => {
  const base = { id: "a", name: "n", icon: "i", group: "g", auth: "oauth", fields: [], status() {}, signIn() {}, signOut() {}, actions: { list: { kind: "read", label: "L", run: async (ctx) => ctx.config } } };
  assert.equal(validate({ ...base, inbox: { action: "list", label: "T" }, details: "list", events: { made: { label: "M", action: "list" } } }), null);
  assert.match(validate({ ...base, inbox: { action: "nope", label: "T" } }), /inbox/);
  assert.match(validate({ ...base, inbox: { action: "list" } }), /inbox/);
  assert.match(validate({ ...base, details: "nope" }), /details/);
  assert.match(validate({ ...base, events: { made: { label: "M", action: "nope" } } }), /events/);
  const t = setup();
  t.mk("a", "zen", `export default { id: "zen", name: "Z", icon: "x", group: "Tools", auth: "oauth", fields: [],
    status: async () => ({ installed: true, signedIn: true, detail: "" }), signIn() {}, signOut() {},
    inbox: { action: "list", label: "Tickets" }, details: "list", events: { made: { label: "New", action: "list" } },
    actions: { list: { kind: "read", label: "L", run: async (ctx) => ctx.config } } };`);
  const c = createConnectors({ dirs: [path.join(t.tmp, "a")], secrets, platform: linux, integrations: () => ({ zen: { subdomain: "acme" } }) });
  await c.loaded;
  const [v] = await c.list();
  assert.deepEqual([v.inbox, v.details, v.events], [{ action: "list", label: "Tickets" }, "list", [{ name: "made", label: "New" }]]);
  assert.deepEqual(c.events(), { zen: { made: "list" } });
  assert.deepEqual(await c.action("zen", "list"), { subdomain: "acme" });
  t.cleanup();
});

test("validate checks adminFields; they reach the view, and saved integrations reach ctx.config", async () => {
  const base = { id: "a", name: "n", icon: "i", group: "g", auth: "oauth", fields: [], status() {}, signIn() {}, signOut() {}, actions: {} };
  const field = { key: "clientId", label: "Client ID", type: "text", required: true };
  assert.equal(validate({ ...base, adminFields: [field, { key: "p", label: "Port", type: "number" }] }), null);
  for (const bad of ["x", [null], [{ ...field, type: "bool" }], [{ ...field, key: "" }], [{ ...field, required: "yes" }]]) assert.match(validate({ ...base, adminFields: bad }), /adminFields/);
  const t = setup();
  t.mk("a", "z", `export default { id: "z", name: "Z", icon: "x", group: "Tools", auth: "oauth", fields: [], adminFields: [{ key: "subdomain", label: "Subdomain", type: "text", required: true }],
    status: (ctx) => ctx.config.subdomain ? { installed: true, signedIn: false, detail: "" } : { installed: true, signedIn: false, configured: false, detail: "Ask" }, signIn() {}, signOut() {}, actions: {} };`);
  let cfg = {};
  const c = createConnectors({ dirs: [path.join(t.tmp, "a")], secrets, platform: linux, integrations: () => cfg });
  const row = async () => (await c.list(true)).find((v) => v.id === "z");
  assert.deepEqual([(await row()).adminFields.map((f) => f.key), (await row()).status.configured], [["subdomain"], false]);
  cfg = { z: { subdomain: "acme" } };
  assert.equal((await row()).status.configured, undefined);
  t.cleanup();
});

test("a localOnly action refuses callers that are not on this PC", async () => {
  const t = setup();
  t.mk("a", "alpha", good("alpha").replace("look: {", 'look: { localOnly: true,'));
  const c = createConnectors({ dirs: [path.join(t.tmp, "a")], secrets, platform: linux });
  for (const local of [undefined, false]) {
    const r = await call(c, "POST", "/api/connectors/alpha/actions/look", {}, local);
    assert.equal(r.code, 403);
  }
  assert.deepEqual((await call(c, "POST", "/api/connectors/alpha/actions/look", { x: 1 }, true)).body, { a: { x: 1 } });
  t.cleanup();
});
