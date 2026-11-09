import test from "node:test";
import net from "node:net";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createTeamApp } from "./app.mjs";
import { createAudit } from "./audit.mjs";
import { memoryStore as fakeStore } from "./memoryStore.mjs";

const ORIGIN = "http://canopy.test";
const USERS = {
  alice: { sub: "s-alice", email: "alice@x.test", name: "Alice", groups: ["canopy-admins"] },
  bob: { sub: "s-bob", email: "bob@x.test", name: "Bob", groups: ["canopy-devs"] },
  carol: { sub: "s-carol", email: "carol@x.test", name: "Carol", groups: ["canopy-devs"] },
  vic: { sub: "s-vic", email: "vic@x.test", name: "Vic", groups: ["canopy-viewers"] },
  nobody: { sub: "s-nobody", email: "nobody@x.test", name: "Nobody", groups: ["unrelated"] },
};

function fakeTelemetry() {
  const span = () => ({ traceId: "t".repeat(32), spanId: "s".repeat(16), setAttribute() {}, setStatus() {}, end() {}, traceparent: () => "" });
  return {
    spans: [], logs: [],
    startSpan(name, o) { this.spans.push({ name, o }); return span(); },
    log(...a) { this.logs.push(a); },
    counter: () => ({ add() {} }),
    histogram: () => ({ record() {} }),
  };
}

function setup({ fallback = false, maxPerUser = 3, codexEnabled = false, distDir } = {}) {
  const clock = { t: Date.UTC(2026, 10, 8) };
  const config = {
    publicUrl: ORIGIN, sessionSecret: "x".repeat(40),
    auth: { roleMap: { "canopy-admins": "admin", "canopy-devs": "member", "canopy-viewers": "viewer" }, noGroupFallback: fallback, sessionHours: 8, groupsRefreshMinutes: 15 },
    agents: { claude: { enabled: true }, codex: { enabled: codexEnabled }, cursor: { enabled: false } },
    sandbox: { maxSessionsPerUser: maxPerUser },
  };
  const store = fakeStore(clock);
  const telemetry = fakeTelemetry();
  const lines = [];
  const audit = createAudit({ store, telemetry, out: { write: (l) => lines.push(JSON.parse(l)) } });
  const published = [];
  const bus = { publish: async (c, m) => published.push([c, m]), subscribe: async () => () => {} };
  const calls = { start: [], prompt: [], stop: [] };
  const sandbox = {
    async start(a) { calls.start.push(a); return { podName: `pod-${a.sessionId.slice(0, 4)}` }; },
    async follow() {}, following: () => false,
    async prompt(id, text) { calls.prompt.push([id, text]); },
    async stop(id) { calls.stop.push(id); },
  };
  const oidc = {
    authorizeUrl: async ({ state }) => `https://idp.test/auth?state=${state}`,
    exchange: async (code) => ({ id_token: code, refresh_token: `rt-${code}` }),
    verifyIdToken: async (t) => { if (!USERS[t]) throw new Error("bad token"); return USERS[t]; },
    refreshed: [],
    refresh: async (rt) => { oidc.refreshed.push(rt); throw new Error("no refresh set"); },
  };
  const app = createTeamApp({ config, store, bus, sandbox, telemetry, oidc, audit, distDir, now: () => clock.t });
  return { app, config, store, telemetry, lines, published, calls, sandbox, oidc, clock };
}

async function serve(ctx, fn) {
  const server = http.createServer((req, res) => ctx.app.handler(req, res));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const req = (path, { method = "GET", cookie, body, headers = {}, origin = ORIGIN } = {}) => fetch(base + path, {
    method, redirect: "manual",
    headers: { ...(origin ? { origin } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const cookieOf = (res, name) => res.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith(`${name}=`));
  const login = async (user, next) => {
    const r1 = await req(`/auth/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
    const state = new URL(r1.headers.get("location")).searchParams.get("state");
    const r2 = await req(`/auth/callback?code=${user}&state=${state}`, { cookie: cookieOf(r1, "canopy_oidc") });
    return { r1, r2, cookie: cookieOf(r2, "canopy_session") };
  };
  try { await fn({ req, login, cookieOf }); } finally { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); }
}

test("two users in two groups get two roles", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const alice = await login("alice");
    const bob = await login("bob");
    assert.equal(alice.r2.status, 302);
    const a = await (await req("/api/me", { cookie: alice.cookie })).json();
    const b = await (await req("/api/me", { cookie: bob.cookie })).json();
    assert.equal(a.role, "admin");
    assert.equal(b.role, "member");
    assert.deepEqual(a.can, { startSession: true, readAllSessions: true, readAudit: true });
    assert.deepEqual(b.can, { startSession: true, readAllSessions: false, readAudit: false });
    assert.equal((await req("/api/me")).status, 401);
  });
});

test("a user in no mapped group gets 403 and no session", async () => {
  const ctx = setup();
  await serve(ctx, async ({ login }) => {
    const r = await login("nobody");
    assert.equal(r.r2.status, 403);
    assert.deepEqual(await r.r2.json(), { error: "no access" });
    assert.equal(r.cookie, undefined);
    assert.equal(ctx.store.s.web.size, 0);
    const denied = ctx.lines.find((l) => l.action === "auth.sign_in_denied");
    assert.equal(denied.user, "nobody@x.test");
  });
});

test("noGroupFallback gives viewer", async () => {
  const ctx = setup({ fallback: true });
  await serve(ctx, async ({ req, login }) => {
    const r = await login("nobody");
    assert.equal(r.r2.status, 302);
    assert.equal((await (await req("/api/me", { cookie: r.cookie })).json()).role, "viewer");
  });
});

test("role headers and body fields change nothing; role follows the current role map", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    const vic = await login("vic");
    const me = await (await req("/api/me?role=admin", { cookie: bob.cookie, headers: { "x-canopy-role": "admin", "x-canopy-groups": "canopy-admins" } })).json();
    assert.equal(me.role, "member");
    assert.equal((await req("/api/audit", { cookie: bob.cookie, headers: { "x-canopy-role": "admin" } })).status, 403);
    const start = await req("/api/sessions", { method: "POST", cookie: vic.cookie, body: { agent: "claude", prompt: "hi", role: "admin", groups: ["canopy-admins"] } });
    assert.equal(start.status, 403);
    ctx.config.auth.roleMap["canopy-devs"] = "viewer";
    assert.equal((await (await req("/api/me", { cookie: bob.cookie })).json()).role, "viewer");
  });
});

test("viewer cannot start a session and the denial is audited", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const vic = await login("vic");
    const r = await req("/api/sessions", { method: "POST", cookie: vic.cookie, body: { agent: "claude", prompt: "hi" } });
    assert.equal(r.status, 403);
    assert.equal(ctx.calls.start.length, 0);
    const line = ctx.lines.find((l) => l.action === "session.start_denied");
    assert.equal(line.role, "viewer");
    assert.equal(line.user, "vic@x.test");
  });
});

test("disabled agent gets 403 and sandbox.start is never called", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    const r = await req("/api/sessions", { method: "POST", cookie: bob.cookie, body: { agent: "codex", prompt: "hi" } });
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { error: "agent disabled by policy" });
    assert.equal(ctx.calls.start.length, 0);
    assert.equal(ctx.store.s.sessions.size, 0);
    assert.equal(ctx.lines.filter((l) => l.action === "session.start_denied").length, 1);
  });
});

test("bad input gets 400", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    const post = (body) => req("/api/sessions", { method: "POST", cookie: bob.cookie, body });
    assert.equal((await post({ agent: "claude", prompt: "" })).status, 400);
    assert.equal((await post({ agent: "nope", prompt: "x" })).status, 400);
    assert.equal((await post({ agent: "claude", prompt: "x", repo: "git@host:a/b.git" })).status, 400);
    assert.equal((await post({ agent: "claude", prompt: "x", repo: "http://host/a.git" })).status, 400);
    for (const repo of ["https://github.com/a/b; rm -rf /", "https://github.com/a/b c", "https://github.com/a/b`id`", `https://github.com/${"a".repeat(300)}`]) {
      assert.equal((await post({ agent: "claude", prompt: "x", repo })).status, 400, repo.slice(0, 40));
    }
    const long = await post({ agent: "claude", prompt: "x".repeat(32_001) });
    assert.equal((await long.json()).error, "prompt too long (max 32000)");
    assert.equal((await req("/api/sessions", { method: "POST", cookie: bob.cookie, body: { prompt: "x".repeat(70_000) } })).status, 413);
  });
});

test("per-user limit gives 429", async () => {
  const ctx = setup({ maxPerUser: 1 });
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    const carol = await login("carol");
    const post = (c) => req("/api/sessions", { method: "POST", cookie: c, body: { agent: "claude", prompt: "hi" } });
    assert.equal((await post(bob.cookie)).status, 201);
    const over = await post(bob.cookie);
    assert.equal(over.status, 429);
    assert.equal((await over.json()).error, "You have 1 active chats. End one to start another.");
    assert.equal((await post(carol.cookie)).status, 201);
    assert.equal(ctx.calls.start.length, 2);
  });
});

test("audit lines for sign-in, start, prompt and tool carry user and role", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    const start = await req("/api/sessions", { method: "POST", cookie: bob.cookie, body: { agent: "claude", prompt: "secret prompt" } });
    const { id, podName } = await start.json();
    assert.ok(podName);
    const p = await req(`/api/sessions/${id}/prompt`, { method: "POST", cookie: bob.cookie, body: { text: "more secret" } });
    assert.equal(p.status, 202);
    await ctx.app.onSandboxEvent(id, { seq: 1, ts: "2026-11-08T00:00:00Z", kind: "tool", name: "Bash" });
    await ctx.app.onSandboxEvent(id, { seq: 2, ts: "2026-11-08T00:00:01Z", kind: "text", text: "hello" });

    const by = (a) => ctx.lines.find((l) => l.action === a);
    for (const a of ["auth.sign_in", "session.start", "session.prompt", "session.tool"]) {
      assert.equal(by(a).user, "bob@x.test", a);
      assert.equal(by(a).sub, "s-bob", a);
      assert.equal(by(a).role, "member", a);
      assert.equal(by(a).type, "audit");
    }
    assert.equal(by("session.start").target, id);
    assert.deepEqual(by("session.tool").detail, { name: "Bash" });
    assert.deepEqual(ctx.lines.filter((l) => l.action === "session.prompt").map((l) => l.detail.chars), [13, 11]);
    assert.equal(by("session.prompt").detail.text, undefined);
    assert.ok(!JSON.stringify(ctx.lines).includes("secret"));
    assert.equal(ctx.store.s.audit.length, ctx.lines.length);
    assert.equal(ctx.store.s.events.length, 2);
    assert.equal(ctx.published.length, 2);
    assert.equal(ctx.published[0][0], "canopy:events");
    assert.equal(JSON.parse(ctx.published[0][1]).sessionId, id);

    await ctx.app.onSandboxEvent(id, { seq: 3, ts: "2026-11-08T00:00:02Z", kind: "status", status: "ended" });
    assert.equal(ctx.store.s.sessions.get(id).status, "ended");
    assert.equal((await req(`/api/sessions/${id}/prompt`, { method: "POST", cookie: bob.cookie, body: { text: "x" } })).status, 409);
  });
});

test("stop is audited and members stop only their own sessions", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    const carol = await login("carol");
    const alice = await login("alice");
    const { id } = await (await req("/api/sessions", { method: "POST", cookie: bob.cookie, body: { agent: "claude", prompt: "hi" } })).json();
    assert.equal((await req(`/api/sessions/${id}`, { method: "DELETE", cookie: carol.cookie, body: {} })).status, 403);
    assert.equal((await req(`/api/sessions/${id}`, { method: "DELETE", cookie: alice.cookie, body: {} })).status, 200);
    assert.deepEqual(ctx.calls.stop, [id]);
    const line = ctx.lines.find((l) => l.action === "session.stop");
    assert.equal(line.user, "alice@x.test");
    assert.equal(line.role, "admin");
  });
});

test("bad next is replaced by /", async () => {
  const ctx = setup();
  await serve(ctx, async ({ login }) => {
    for (const bad of ["//evil.test", "https://evil.test/x", "/\\evil.test", "evil", "/ok\r\nx: y", "/\t/evil.test", "/x\u0001"]) {
      assert.equal((await login("bob", bad)).r2.headers.get("location"), "/", bad);
    }
    assert.equal((await login("bob", "/sessions?x=1")).r2.headers.get("location"), "/sessions?x=1");
    assert.equal((await login("bob")).r2.headers.get("location"), "/");
  });
});

test("callback rejects a missing, tampered or mismatched login cookie", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, cookieOf }) => {
    const r1 = await req("/auth/login");
    const state = new URL(r1.headers.get("location")).searchParams.get("state");
    const c = cookieOf(r1, "canopy_oidc");
    assert.equal((await req(`/auth/callback?code=bob&state=${state}`)).status, 400);
    assert.equal((await req(`/auth/callback?code=bob&state=other`, { cookie: c })).status, 400);
    assert.equal((await req(`/auth/callback?code=bob&state=${state}`, { cookie: `${c}x` })).status, 400);
    assert.equal((await req(`/auth/callback?code=unknown&state=${state}`, { cookie: c })).status, 401);
    assert.equal(ctx.store.s.web.size, 0);
    assert.equal(ctx.lines.filter((l) => l.action === "auth.sign_in_denied").length, 4);
  });
});

test("Origin mismatch is 403 and content type is enforced", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    const body = { agent: "claude", prompt: "hi" };
    assert.equal((await req("/api/sessions", { method: "POST", cookie: bob.cookie, body, origin: "http://evil.test" })).status, 403);
    assert.equal((await req("/auth/logout", { method: "POST", cookie: bob.cookie, body: {}, origin: "http://evil.test" })).status, 403);
    assert.equal((await req("/api/sessions", { method: "POST", cookie: bob.cookie, body: "x", headers: { "content-type": "text/plain" } })).status, 415);
    assert.equal(ctx.calls.start.length, 0);
    assert.equal((await req("/api/sessions", { method: "POST", cookie: bob.cookie, body })).status, 201);
  });
});

test("members cannot read others' sessions or the audit log", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    const carol = await login("carol");
    const alice = await login("alice");
    const { id } = await (await req("/api/sessions", { method: "POST", cookie: bob.cookie, body: { agent: "claude", prompt: "hi" } })).json();
    assert.equal((await req(`/api/sessions/${id}`, { cookie: carol.cookie })).status, 403);
    assert.equal((await req(`/api/sessions/${id}/stream`, { cookie: carol.cookie })).status, 403);
    assert.equal((await req(`/api/sessions/${id}/prompt`, { method: "POST", cookie: carol.cookie, body: { text: "x" } })).status, 403);
    assert.equal((await req(`/api/sessions/${id}/prompt`, { method: "POST", cookie: alice.cookie, body: { text: "x" } })).status, 403);
    assert.deepEqual(await (await req("/api/sessions", { cookie: carol.cookie })).json(), []);
    assert.equal((await (await req("/api/sessions", { cookie: bob.cookie })).json()).length, 1);
    assert.equal((await (await req("/api/sessions", { cookie: alice.cookie })).json()).length, 1);
    assert.equal((await req(`/api/sessions/${id}`, { cookie: bob.cookie })).status, 200);
    assert.equal((await req(`/api/sessions/${id}`, { cookie: alice.cookie })).status, 200);
    assert.equal((await req("/api/audit", { cookie: carol.cookie })).status, 403);
    const rows = await (await req("/api/audit?limit=2", { cookie: alice.cookie })).json();
    assert.equal(rows.length, 2);
  });
});

test("logout deletes the session; health routes need no auth; unknown routes 404", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    assert.equal((await req("/healthz")).status, 200);
    assert.equal((await req("/readyz")).status, 200);
    assert.equal((await req("/nope")).status, 404);
    assert.equal((await req("/auth/logout", { method: "POST", cookie: bob.cookie, body: {} })).status, 200);
    assert.equal((await req("/api/me", { cookie: bob.cookie })).status, 401);
  });
});

test("SSE streams replayed and live events for the owner only", async () => {
  const ctx = setup();
  let handler;
  ctx.app = createTeamApp({
    config: ctx.config, store: ctx.store, sandbox: ctx.sandbox, telemetry: ctx.telemetry,
    oidc: { authorizeUrl: async ({ state }) => `https://idp.test/auth?state=${state}`, exchange: async (c) => ({ id_token: c }), verifyIdToken: async (t) => USERS[t] },
    audit: createAudit({ store: ctx.store, telemetry: ctx.telemetry, out: { write() {} } }),
    bus: { publish: async (c, m) => handler?.(m), subscribe: async (c, h) => { handler = h; return () => {}; } },
  });
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    const { id } = await (await req("/api/sessions", { method: "POST", cookie: bob.cookie, body: { agent: "claude", prompt: "hi" } })).json();
    await ctx.app.onSandboxEvent(id, { seq: 1, ts: "t", kind: "text", text: "first" });
    const res = await req(`/api/sessions/${id}/stream`, { cookie: bob.cookie });
    assert.equal(res.headers.get("content-type"), "text/event-stream");
    const reader = res.body.getReader();
    let text = "";
    const read = async (needle) => {
      while (!text.includes(needle)) text += new TextDecoder().decode((await reader.read()).value);
    };
    await read('"first"');
    await ctx.app.onSandboxEvent(id, { seq: 2, ts: "t", kind: "text", text: "second" });
    await read('"second"');
    assert.match(text, /event: event/);
    await reader.cancel();
  });
});

test("adopt follows only sessions this process can lock", async () => {
  const ctx = setup();
  const followed = [];
  ctx.sandbox.follow = async (id, seq) => followed.push([id, seq]);
  await ctx.store.createSession({ id: "a", ownerSub: "s", agent: "claude", status: "running" });
  await ctx.store.createSession({ id: "b", ownerSub: "s", agent: "claude", status: "running" });
  ctx.store.locks.add("b");
  await ctx.store.appendEvent("a", { seq: 7, kind: "text" });
  await ctx.app.adopt();
  assert.deepEqual(followed, [["a", 7]]);
});

test("a group change at the provider applies at the next refresh without a new sign-in", async () => {
  const ctx = setup();
  USERS.aliceDemoted = { ...USERS.alice, groups: ["canopy-devs"] };
  ctx.oidc.refresh = async (rt) => { ctx.oidc.refreshed.push(rt); return { id_token: "aliceDemoted", refresh_token: "rt-rotated" }; };
  await serve(ctx, async ({ req, login }) => {
    const alice = await login("alice");
    const sealed = [...ctx.store.s.web.values()][0].refreshSealed;
    assert.ok(sealed && !sealed.includes("rt-alice"), "refresh token is stored sealed");
    assert.equal((await (await req("/api/me", { cookie: alice.cookie })).json()).role, "admin");
    assert.deepEqual(ctx.oidc.refreshed, [], "no refresh before the interval");
    ctx.clock.t += 15 * 60_000;
    assert.equal((await (await req("/api/me", { cookie: alice.cookie })).json()).role, "member");
    assert.deepEqual(ctx.oidc.refreshed, ["rt-alice"]);
    assert.equal((await (await req("/api/audit", { cookie: alice.cookie })).status), 403);
    const changed = ctx.store.s.audit.find((r) => r.action === "auth.role_changed");
    assert.equal(changed.role, "member");
    assert.deepEqual(changed.detail, { from: "admin" });
    ctx.clock.t += 15 * 60_000;
    await req("/api/me", { cookie: alice.cookie });
    assert.deepEqual(ctx.oidc.refreshed, ["rt-alice", "rt-rotated"], "the rotated refresh token is used next");
  });
  delete USERS.aliceDemoted;
});

test("a provider refusal on refresh ends the session; an outage keeps it", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    ctx.oidc.refresh = async () => { throw new Error("connect ECONNREFUSED"); };
    ctx.clock.t += 15 * 60_000;
    assert.equal((await req("/api/me", { cookie: bob.cookie })).status, 200);
    ctx.oidc.refresh = async () => { throw Object.assign(new Error("token endpoint returned 429"), { status: 429 }); };
    ctx.clock.t += 15 * 60_000;
    assert.equal((await req("/api/me", { cookie: bob.cookie })).status, 200);
    ctx.oidc.refresh = async () => ({ id_token: "bob" });
    const verify = ctx.oidc.verifyIdToken;
    ctx.oidc.verifyIdToken = async () => { throw Object.assign(new Error("jwks returned 503"), { status: 503 }); };
    ctx.clock.t += 15 * 60_000;
    assert.equal((await req("/api/me", { cookie: bob.cookie })).status, 200);
    ctx.oidc.verifyIdToken = async () => { throw new TypeError("fetch failed"); };
    ctx.clock.t += 15 * 60_000;
    assert.equal((await req("/api/me", { cookie: bob.cookie })).status, 200);
    ctx.oidc.verifyIdToken = verify;
    assert.equal(ctx.store.s.audit.filter((r) => r.action === "auth.refresh_denied").length, 0);
    ctx.oidc.refresh = async () => { throw Object.assign(new Error("token endpoint returned 400"), { status: 400 }); };
    ctx.clock.t += 15 * 60_000;
    assert.equal((await req("/api/me", { cookie: bob.cookie })).status, 401);
    assert.equal(ctx.store.s.web.size, 0);
    const denied = ctx.store.s.audit.find((r) => r.action === "auth.refresh_denied");
    assert.equal(denied.email, "bob@x.test");
  });
});

test("an unreadable stored refresh token ends the session", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    [...ctx.store.s.web.values()][0].refreshSealed = "tampered";
    ctx.clock.t += 15 * 60_000;
    assert.equal((await req("/api/me", { cookie: bob.cookie })).status, 401);
  });
});

test("a refreshed token for another user ends the session", async () => {
  const ctx = setup();
  ctx.oidc.refresh = async () => ({ id_token: "carol" });
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    ctx.clock.t += 15 * 60_000;
    assert.equal((await req("/api/me", { cookie: bob.cookie })).status, 401);
  });
});

test("the web app is served with the team marker; api and auth misses stay JSON 404s", async (t) => {
  const distDir = fs.mkdtempSync(path.join(os.tmpdir(), "team-dist-"));
  t.after(() => fs.rmSync(distDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(distDir, "index.html"), "<!doctype html><html><head><title>Canopy</title></head><body></body></html>");
  fs.writeFileSync(path.join(distDir, "app.css"), "body{}");
  const ctx = setup({ distDir });
  await serve(ctx, async ({ req }) => {
    for (const p of ["/", "/chat/abc"]) {
      const r = await req(p);
      assert.equal(r.status, 200);
      assert.match(r.headers.get("content-security-policy"), /default-src/);
      assert.match(await r.text(), /<head><meta name="canopy-team" content="1">/);
    }
    assert.equal(await (await req("/app.css")).text(), "body{}");
    for (const p of ["/api/nope", "/auth", "/api"]) {
      const r = await req(p);
      assert.equal(r.status, 404);
      assert.deepEqual(await r.json(), { error: "not found" });
    }
    assert.equal((await req("/", { method: "POST", body: {} })).status, 404);
  });
});

test("a session row keeps its repo and a title from the first prompt line", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const { cookie } = await login("bob");
    const r = await req("/api/sessions", { method: "POST", cookie, body: { agent: "claude", prompt: "  Fix the login bug\nmore detail", repo: "https://git.test/acme/app" } });
    assert.equal(r.status, 201);
    const [row] = await (await req("/api/sessions", { cookie })).json();
    assert.equal(row.title, "Fix the login bug");
    assert.equal(row.repo, "https://git.test/acme/app");
  });
});

test("concurrent starts from one user cannot exceed the session limit", async () => {
  const ctx = setup({ maxPerUser: 2 });
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    const post = () => req("/api/sessions", { method: "POST", cookie: bob.cookie, body: { agent: "claude", prompt: "hi" } });
    const codes = (await Promise.all([post(), post(), post(), post()])).map((r) => r.status).sort();
    assert.deepEqual(codes, [201, 201, 429, 429]);
  });
});

test("adopt ends sessions a dead server left in starting", async () => {
  const ctx = setup();
  await ctx.store.createSession({ id: "old", ownerSub: "s", agent: "claude", status: "starting" });
  ctx.clock.t += 301_000;
  await ctx.store.createSession({ id: "new", ownerSub: "s", agent: "claude", status: "starting" });
  await ctx.app.adopt();
  assert.equal((await ctx.store.getSession("old")).status, "ended");
  assert.equal((await ctx.store.getSession("new")).status, "starting");
  assert.deepEqual(ctx.calls.stop, ["old"]);
});

test("a repo URL carrying credentials is rejected before anything starts", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req, login }) => {
    const bob = await login("bob");
    const start = (repo) => req("/api/sessions", { method: "POST", cookie: bob.cookie, body: { agent: "claude", prompt: "hi", repo } });
    for (const repo of ["https://user:tok@github.com/o/r", "https://tok@github.com/o/r"]) {
      const r = await start(repo);
      assert.equal(r.status, 400);
      assert.equal((await r.json()).error, "repo must not contain credentials");
    }
    assert.equal((await start("http://github.com/o/r")).status, 400);
    assert.equal(ctx.calls.start.length, 0);
    assert.equal((await start("https://github.com/o/r")).status, 201);
  });
});

test("an unparseable request target gets 400 and the server survives", async () => {
  const ctx = setup();
  await serve(ctx, async ({ req }) => {
    const port = new URL((await req("/healthz")).url).port;
    const raw = await new Promise((resolve) => {
      const s = net.connect(Number(port), "127.0.0.1", () => s.write("GET http://%/ HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"));
      let d = "";
      s.on("data", (c) => (d += c));
      s.on("close", () => resolve(d));
    });
    assert.match(raw, /^HTTP\/1\.1 400/);
    assert.ok((await req("/healthz")).status < 500);
  });
});
