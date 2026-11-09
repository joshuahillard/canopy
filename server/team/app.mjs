import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { json } from "../http.mjs";
import { roleFor, can } from "./roles.mjs";
import { challengeFor, newVerifier, randomToken } from "./oidc.mjs";
import { createStatic } from "../static.mjs";

const MAX_BODY = 64 * 1024;
const LOGIN_TTL_MS = 10 * 60 * 1000;
const PING_MS = 25_000;
const CHANNEL = "canopy:events";
const AGENT_NAMES = ["claude", "codex", "cursor"];

const httpError = (status, error) => Object.assign(new Error(error), { status, body: { error } });

const parseCookies = (header = "") => Object.fromEntries(header.split(";").map((p) => {
  const i = p.indexOf("=");
  return i === -1 ? [p.trim(), ""] : [p.slice(0, i).trim(), p.slice(i + 1).trim()];
}).filter(([k]) => k));

const groupsOf = (identity) => (Array.isArray(identity.groups) ? identity.groups : [identity.groups]).filter((g) => typeof g === "string");

const safeNext = (n) => typeof n === "string" && /^\/(?![/\\])[^\\\x00-\x20\x7f]*$/.test(n) ? n : "/";

const ROUTES = [
  ["GET", "/healthz"], ["GET", "/readyz"], ["GET", "/auth/login"], ["GET", "/auth/callback"], ["POST", "/auth/logout"],
  ["GET", "/api/me"], ["GET", "/api/agents"], ["POST", "/api/sessions"], ["GET", "/api/sessions"],
  ["GET", "/api/sessions/:id"], ["POST", "/api/sessions/:id/prompt"], ["DELETE", "/api/sessions/:id"],
  ["GET", "/api/sessions/:id/stream"], ["GET", "/api/audit"],
].map(([method, route]) => ({ method, route, re: new RegExp(`^${route.replace(":id", "([^/]+)")}$`) }));

// Longer than the sandbox readiness wait (120s default), so no live start() is still running.
const STARTING_STALE_SEC = 300;

export function createTeamApp({ config, store, bus, sandbox, telemetry, oidc, audit, distDir, now = Date.now }) {
  const origin = new URL(config.publicUrl).origin;
  const secure = config.publicUrl.startsWith("https:");
  const requests = telemetry.counter("canopy.http.requests");
  const duration = telemetry.histogram("canopy.http.duration");
  const started = telemetry.counter("canopy.sessions.started");
  const clients = new Map();
  let subscribed = null;
  // The web app is the local Canopy build; the meta tag switches its API calls to the team routes.
  const serveStatic = distDir && createStatic(distDir, { html: (h) => h.replace("<head>", '<head><meta name="canopy-team" content="1">') });

  const sign = (payload) => {
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return `${body}.${createHmac("sha256", config.sessionSecret).update(body).digest("base64url")}`;
  };
  const unsign = (value) => {
    const [body, mac] = String(value ?? "").split(".");
    if (!body || !mac) return null;
    const want = createHmac("sha256", config.sessionSecret).update(body).digest();
    const got = Buffer.from(mac, "base64url");
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
    try { return JSON.parse(Buffer.from(body, "base64url").toString()); } catch { return null; }
  };
  // Refresh tokens are stored sealed with AES-256-GCM under a key derived from the session secret.
  const sealKey = createHash("sha256").update(`canopy-refresh:${config.sessionSecret}`).digest();
  const seal = (text) => {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", sealKey, iv);
    const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64url");
  };
  // An unreadable token (for example after SESSION_SECRET rotates) ends the session like a provider refusal.
  const unseal = (sealed) => {
    try {
      const b = Buffer.from(sealed, "base64url");
      const d = createDecipheriv("aes-256-gcm", sealKey, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
    } catch {
      throw Object.assign(new Error("stored refresh token is unreadable"), { status: 401 });
    }
  };
  const refreshMs = config.auth.groupsRefreshMinutes * 60_000;

  const cookie = (name, value, maxAge) =>
    `${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;

  function readJson(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      let over = false;
      req.on("data", (c) => {
        size += c.length;
        if (size > MAX_BODY) over = true;
        else chunks.push(c);
      });
      req.on("error", reject);
      req.on("end", () => {
        if (over) return reject(httpError(413, "body too large"));
        const text = Buffer.concat(chunks).toString("utf8");
        if (!text.trim()) return resolve({});
        try {
          const body = JSON.parse(text);
          if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
          resolve(body);
        } catch { reject(httpError(400, "bad JSON")); }
      });
    });
  }

  // Re-reads groups from the provider with the refresh token. A refusal from the provider ends the session;
  // an outage, timeout or rate limit keeps the current groups until the next try.
  async function refreshGroups(token, web) {
    const user = { sub: web.sub, email: web.email, name: web.name };
    const before = roleFor(web.groups, config.auth.roleMap, config.auth.noGroupFallback);
    let groups = web.groups;
    let refreshSealed = web.refreshSealed;
    try {
      const tokens = await oidc.refresh(unseal(web.refreshSealed));
      if (tokens.id_token) {
        // A token that fails verification is a refusal; a key fetch that fails or times out is an outage.
        const identity = await oidc.verifyIdToken(tokens.id_token, null).catch((e) => {
          if (e.status === undefined && e.name !== "TimeoutError" && !(e instanceof TypeError)) e.status = 401;
          throw e;
        });
        if (identity.sub !== web.sub) throw Object.assign(new Error("refreshed token is for another user"), { status: 401 });
        groups = groupsOf(identity);
      }
      if (tokens.refresh_token) refreshSealed = seal(tokens.refresh_token);
    } catch (e) {
      if (e.status === undefined || e.status >= 500 || e.status === 408 || e.status === 429) {
        telemetry.log("WARN", `group refresh failed, keeping current groups: ${e.message}`, { "enduser.id": web.sub });
        return web;
      }
      await store.deleteWebSession(token);
      await audit.record({ action: "auth.refresh_denied", user, role: null, detail: { reason: e.message } });
      throw httpError(401, "unauthorized");
    }
    await store.updateWebSessionGroups(token, { groups, refreshSealed });
    const after = roleFor(groups, config.auth.roleMap, config.auth.noGroupFallback);
    if (before !== after) await audit.record({ action: "auth.role_changed", user, role: after, detail: { from: before } });
    return { ...web, groups, refreshSealed };
  }

  async function authenticate(req) {
    const sid = parseCookies(req.headers.cookie).canopy_session;
    let web = sid ? await store.getWebSession(sid) : null;
    if (!web) throw httpError(401, "unauthorized");
    if (web.refreshSealed && now() - new Date(web.groupsAt).getTime() >= refreshMs && await store.claimGroupsRefresh(sid, refreshMs / 1000)) {
      web = await refreshGroups(sid, web);
    }
    const groups = Array.isArray(web.groups) ? web.groups : [];
    const role = roleFor(groups, config.auth.roleMap, config.auth.noGroupFallback);
    if (!role) throw httpError(403, "no access");
    return { token: sid, user: { sub: web.sub, email: web.email, name: web.name }, groups, role };
  }

  const visible = (a, s) => s.ownerSub === a.user.sub || can(a.role, "readAllSessions");

  async function loadSession(a, id) {
    const s = await store.getSession(id);
    if (!s) throw httpError(404, "not found");
    if (!visible(a, s)) throw httpError(403, "forbidden");
    return s;
  }

  function fanOut(raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    for (const c of clients.get(msg.sessionId) ?? []) c.push(msg.event);
  }

  function ensureSubscribed() {
    subscribed ??= Promise.resolve(bus.subscribe(CHANNEL, fanOut)).catch((e) => { subscribed = null; throw e; });
    return subscribed;
  }

  async function handleLogin({ req, res, url }) {
    const state = randomToken(), nonce = randomToken(), verifier = newVerifier();
    const next = safeNext(url.searchParams.get("next"));
    const authorize = await oidc.authorizeUrl({ state, nonce, codeChallenge: challengeFor(verifier) });
    res.writeHead(302, {
      location: authorize,
      "set-cookie": cookie("canopy_oidc", sign({ state, nonce, verifier, next, exp: now() + LOGIN_TTL_MS }), LOGIN_TTL_MS / 1000),
    });
    res.end();
  }

  async function handleCallback({ req, res, url, span }) {
    const clearOidc = cookie("canopy_oidc", "", 0);
    const deny = async (status, error, reason, user) => {
      await audit.record({ action: "auth.sign_in_denied", user, role: null, detail: { reason }, span });
      json(res, status, { error }, { "set-cookie": clearOidc });
    };
    const login = unsign(parseCookies(req.headers.cookie).canopy_oidc);
    const state = url.searchParams.get("state");
    const code = url.searchParams.get("code");
    if (!login || login.exp < now() || !state || state !== login.state || !code) return deny(400, "bad login state", "bad state");

    let identity, tokens;
    try {
      tokens = await oidc.exchange(code, login.verifier);
      identity = await oidc.verifyIdToken(tokens.id_token, login.nonce);
    } catch (e) {
      return deny(401, "sign-in failed", `token rejected: ${e.message}`);
    }
    const groups = groupsOf(identity);
    const user = { sub: identity.sub, email: identity.email, name: identity.name };
    const role = roleFor(groups, config.auth.roleMap, config.auth.noGroupFallback);
    if (!role) return deny(403, "no access", "no mapped group", user);

    const token = await store.createWebSession({
      ...user, groups, expiresAt: new Date(now() + config.auth.sessionHours * 3600_000),
      refreshSealed: tokens.refresh_token ? seal(tokens.refresh_token) : null,
    });
    await audit.record({ action: "auth.sign_in", user, role, detail: {}, span });
    res.writeHead(302, {
      location: safeNext(login.next),
      "set-cookie": [cookie("canopy_session", token, Math.floor(config.auth.sessionHours * 3600)), clearOidc],
    });
    res.end();
  }

  async function handleLogout({ req, res }) {
    await store.deleteWebSession(parseCookies(req.headers.cookie).canopy_session);
    json(res, 200, { ok: true }, { "set-cookie": cookie("canopy_session", "", 0) });
  }

  async function startSession({ req, res, span }, a) {
    const body = await readJson(req);
    const { agent, prompt, repo } = body;
    const model = body.model ?? (config.agents[agent]?.model || undefined);
    const denied = async (code, status, error, detail = {}) => {
      await audit.record({ action: "session.start_denied", user: a.user, role: a.role, detail: { agent: typeof agent === "string" ? agent : undefined, reason: code, ...detail }, span });
      throw httpError(status, error);
    };
    if (!can(a.role, "startSession")) await denied("role too low", 403, "forbidden");
    if (typeof agent !== "string" || !AGENT_NAMES.includes(agent)) throw httpError(400, "unknown agent");
    if (typeof prompt !== "string" || !prompt.trim()) throw httpError(400, "prompt is required");
    if (prompt.length > 32_000) throw httpError(400, "prompt too long (max 32000)");
    if (model !== undefined && (typeof model !== "string" || model.length > 200)) throw httpError(400, "bad model");
    if (repo !== undefined) {
      let u;
      try { u = typeof repo === "string" && repo.length <= 300 && /^[A-Za-z0-9\-._~:/?#@!$&'()*+,=%[\]]+$/.test(repo) ? new URL(repo) : null; } catch { /* invalid */ }
      if (u?.protocol !== "https:") throw httpError(400, "repo must be an https URL");
      if (u.username || u.password) throw httpError(400, "repo must not contain credentials");
    }
    if (!config.agents[agent]?.enabled) await denied("agent disabled", 403, "agent disabled by policy");

    const id = randomUUID();
    const child = telemetry.startSpan("session.start", { parent: span, attributes: { "canopy.agent": agent, "canopy.session": id } });
    const title = prompt.trim().split("\n")[0].slice(0, 120);
    if (!(await store.createSessionIfUnderLimit({ id, ownerSub: a.user.sub, ownerEmail: a.user.email, agent, model, status: "starting", repo: repo ?? null, title }, config.sandbox.maxSessionsPerUser))) {
      child.end();
      await denied("over limit", 429, `You have ${config.sandbox.maxSessionsPerUser} active chats. End one to start another.`);
    }
    let podName;
    try {
      ({ podName } = await sandbox.start({ sessionId: id, agent, model, prompt, repo }));
      await store.setStatus(id, "running", podName);
      if (await store.tryFollowLock(id)) sandbox.follow(id, 0);
    } catch (e) {
      if (podName) await sandbox.stop(id).catch(() => {});
      child.setStatus("error", e.message);
      child.end();
      await store.end(id);
      telemetry.log("ERROR", `session start failed: ${e.message}`, { "canopy.session": id }, span);
      throw httpError(502, "could not start session");
    }
    child.end();
    started.add(1, { agent });
    await audit.record({ action: "session.start", user: a.user, role: a.role, target: id, detail: { agent, model, repo, prompt: audit.promptDetail(prompt) }, span });
    await audit.record({ action: "session.prompt", user: a.user, role: a.role, target: id, detail: audit.promptDetail(prompt), span });
    json(res, 201, { id, agent, status: "running", podName });
  }

  async function promptSession({ req, res, span }, a, id) {
    const s = await store.getSession(id);
    if (!s) throw httpError(404, "not found");
    if (s.ownerSub !== a.user.sub || !can(a.role, "startSession")) throw httpError(403, "forbidden");
    const { text } = await readJson(req);
    if (typeof text !== "string" || !text.trim()) throw httpError(400, "text is required");
    if (text.length > 32_000) throw httpError(400, "text too long (max 32000)");
    if (s.status === "ended") throw httpError(409, "session ended");
    await sandbox.prompt(id, text);
    await audit.record({ action: "session.prompt", user: a.user, role: a.role, target: id, detail: audit.promptDetail(text), span });
    json(res, 202, { ok: true });
  }

  async function stopSession({ res, span }, a, id) {
    const s = await loadSession(a, id);
    await sandbox.stop(id);
    await store.end(id);
    await store.releaseFollowLock(id);
    await audit.record({ action: "session.stop", user: a.user, role: a.role, target: id, detail: { agent: s.agent, owner: s.ownerEmail }, span });
    json(res, 200, { ok: true });
  }

  async function streamSession({ req, res, url }, a, id) {
    await loadSession(a, id);
    await ensureSubscribed();
    let last = Number(url.searchParams.get("after") ?? req.headers["last-event-id"]) || 0;
    let replaying = true;
    const queued = [];
    const send = (ev) => {
      if (ev.seq <= last) return;
      last = ev.seq;
      res.write(`id: ${ev.seq}\nevent: event\ndata: ${JSON.stringify(ev)}\n\n`);
    };
    const client = { push: (ev) => (replaying ? queued.push(ev) : send(ev)) };
    if (!clients.has(id)) clients.set(id, new Set());
    clients.get(id).add(client);
    const ping = setInterval(() => res.write(": ping\n\n"), PING_MS);
    const cleanup = () => {
      clearInterval(ping);
      clients.get(id)?.delete(client);
      if (!clients.get(id)?.size) clients.delete(id);
    };
    res.on("close", cleanup);
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    res.write(": open\n\n");
    for (const ev of await store.events(id, last)) send(ev);
    replaying = false;
    queued.sort((x, y) => x.seq - y.seq).forEach(send);
  }

  async function handleApi(ctx, route, params) {
    const { res, url } = ctx;
    const a = await authenticate(ctx.req);
    ctx.span.setAttribute("enduser.id", a.user.sub);
    switch (`${ctx.req.method} ${route}`) {
      case "GET /api/me":
        return json(res, 200, {
          ...a.user, groups: a.groups, role: a.role,
          can: { startSession: can(a.role, "startSession"), readAllSessions: can(a.role, "readAllSessions"), readAudit: can(a.role, "readAudit") },
        });
      case "GET /api/agents":
        return json(res, 200, Object.entries(config.agents).map(([name, v]) => ({ name, enabled: v?.enabled === true, permissionMode: v?.permissionMode || "bypassPermissions" })));
      case "POST /api/sessions":
        return startSession(ctx, a);
      case "GET /api/sessions": {
        const all = can(a.role, "readAllSessions");
        return json(res, 200, await store.listSessions(all ? {} : { ownerSub: a.user.sub }));
      }
      case "DELETE /api/sessions/:id":
        return stopSession(ctx, a, params[0]);
      case "GET /api/sessions/:id": {
        const s = await loadSession(a, params[0]);
        return json(res, 200, { ...s, events: await store.events(s.id, 0) });
      }
      case "POST /api/sessions/:id/prompt":
        return promptSession(ctx, a, params[0]);
      case "GET /api/sessions/:id/stream":
        return streamSession(ctx, a, params[0]);
      case "GET /api/audit": {
        if (!can(a.role, "readAudit")) throw httpError(403, "forbidden");
        const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit"), 10) || 100, 1), 1000);
        return json(res, 200, await store.listAudit(limit));
      }
    }
  }

  async function dispatch(ctx, route, params) {
    const { req, res } = ctx;
    if (route === "/healthz") return json(res, 200, { ok: true });
    if (route === "/readyz") {
      try { await store.ping(); return json(res, 200, { ok: true }); } catch { return json(res, 503, { ok: false }); }
    }
    if (req.method === "POST" || req.method === "DELETE") {
      if (req.headers.origin !== undefined && req.headers.origin !== origin) throw httpError(403, "bad origin");
      if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) throw httpError(415, "content-type must be application/json");
    }
    switch (route) {
      case "/auth/login": return handleLogin(ctx);
      case "/auth/callback": return handleCallback(ctx);
      case "/auth/logout": return handleLogout(ctx);
    }
    return handleApi(ctx, route, params);
  }

  async function handler(req, res) {
    const t0 = now();
    let url;
    try { url = new URL(req.url, config.publicUrl); } catch { res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }); return res.end("Bad request"); }
    let route = "unmatched", params = [];
    for (const r of ROUTES) {
      const m = r.method === req.method && r.re.exec(url.pathname);
      if (m) { route = r.route; params = m.slice(1); break; }
    }
    const span = telemetry.startSpan(`${req.method} ${route}`, {
      kind: "server",
      traceparent: req.headers.traceparent,
      attributes: { "http.request.method": req.method, "http.route": route, "url.path": url.pathname },
    });
    res.on("close", () => {
      const status = res.statusCode;
      span.setAttribute("http.response.status_code", status);
      if (status >= 500) span.setStatus("error", `HTTP ${status}`);
      span.end();
      const attrs = { "http.request.method": req.method, "http.route": route, "http.response.status_code": status };
      requests.add(1, attrs);
      duration.record(now() - t0, attrs);
    });
    const ctx = { req, res, url, span };
    try {
      if (route === "unmatched" && serveStatic && req.method === "GET" && !/^\/(api|auth)(\/|$)/.test(url.pathname)) return serveStatic(req, res, url.pathname);
      if (route === "unmatched") throw httpError(404, "not found");
      await dispatch(ctx, route, params);
    } catch (e) {
      if (!e.status) {
        span.setStatus("error", e.message);
        telemetry.log("ERROR", `request failed: ${e.message}`, { "http.route": route }, span);
      }
      if (!res.headersSent) json(res, e.status ?? 500, e.body ?? { error: e.status ? e.message : "internal error" });
      else res.end();
    }
  }

  async function onSandboxEvent(sessionId, event) {
    await store.appendEvent(sessionId, event);
    await bus.publish(CHANNEL, JSON.stringify({ sessionId, event }));
    if (event.kind === "tool") {
      const s = await store.getSession(sessionId);
      if (s) {
        const groups = await store.latestGroups(s.ownerSub);
        await audit.record({
          action: "session.tool", user: { sub: s.ownerSub, email: s.ownerEmail },
          role: roleFor(groups ?? [], config.auth.roleMap, config.auth.noGroupFallback), target: sessionId, detail: { name: event.name },
        });
      }
    }
    if (event.kind === "status" && event.status === "ended") {
      await store.end(sessionId);
      await store.releaseFollowLock(sessionId);
    }
  }

  async function adopt() {
    for (const s of await store.listStaleStarting(STARTING_STALE_SEC)) {
      await sandbox.stop(s.id).catch(() => {});
      await store.end(s.id);
    }
    for (const s of await store.listActive()) {
      try {
        if (sandbox.following(s.id) || !(await store.tryFollowLock(s.id))) continue;
        sandbox.follow(s.id, await store.lastSeq(s.id));
      } catch (e) {
        telemetry.log("ERROR", `adopt failed: ${e.message}`, { "canopy.session": s.id });
      }
    }
  }

  return { handler, onSandboxEvent, adopt };
}
