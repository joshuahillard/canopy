import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { platform } from "../platform.mjs";
import { createStore, id, ROLES, PLAN_STATUS } from "./store.mjs";

const MAX_BODY = 256 * 1024;
const WRITE_CAP = 120;
const WRITE_MS = 60_000;
const MAX_STREAMS_PER_MEMBER = 4;

const json = (res, code, obj, extra = {}) => {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra });
  res.end(JSON.stringify(obj));
};

const readBody = (req, res) => new Promise((resolve) => {
  const chunks = [];
  let size = 0;
  let over = false;
  req.on("data", (c) => {
    if (over) return;
    size += c.length;
    if (size > MAX_BODY) { over = true; json(res, 413, { error: "The request body is too large." }); resolve(null); return; }
    chunks.push(c);
  });
  req.on("end", () => {
    if (over) return;
    const text = Buffer.concat(chunks).toString("utf8");
    let body = {};
    try { if (text.trim()) body = JSON.parse(text); } catch { body = null; }
    if (!body || typeof body !== "object" || Array.isArray(body)) { json(res, 400, { error: "The request body is not valid JSON." }); return resolve(null); }
    resolve(body);
  });
  req.on("error", () => resolve(null));
});

const bearer = (req) => {
  const m = /^Bearer\s+(\S+)/i.exec(req.headers.authorization ?? "");
  return m?.[1];
};

const send = (stream, event, data) => {
  stream.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
};

export function createHost({ dataDir, now = () => Date.now(), port: defaultPort } = {}) {
  const root = dataDir ?? process.env.CANOPY_FOREST_DATA ?? platform.dataPath("forest");
  const store = createStore(root, now);
  const streams = new Map();
  const writes = new Map();
  const pendingLastSeen = new Map();
  let lastMemberFlush = now();

  const mergePendingLastSeen = (list) => {
    for (const [id, seen] of pendingLastSeen) {
      const i = list.findIndex((x) => x.id === id);
      if (i >= 0) list[i] = { ...list[i], lastSeen: seen };
    }
    pendingLastSeen.clear();
    lastMemberFlush = now();
    return list;
  };

  const noteLastSeen = (memberId) => {
    pendingLastSeen.set(memberId, new Date(now()).toISOString());
    const t = now();
    if (t - lastMemberFlush < 60_000) return;
    const list = store.members();
    let changed = false;
    for (const [id, seen] of pendingLastSeen) {
      const i = list.findIndex((x) => x.id === id);
      if (i >= 0 && list[i].lastSeen !== seen) {
        list[i] = { ...list[i], lastSeen: seen };
        changed = true;
      }
    }
    if (changed) store.saveMembers(list, { touchOrg: false });
    pendingLastSeen.clear();
    lastMemberFlush = t;
  };

  const endStreamsFor = (memberId) => {
    for (const [stream, mid] of streams) {
      if (mid !== memberId) continue;
      stream.end();
      streams.delete(stream);
    }
  };

  const canWrite = (memberId) => {
    const t = now();
    const recent = (writes.get(memberId) ?? []).filter((x) => t - x < WRITE_MS);
    if (recent.length >= WRITE_CAP) return false;
    recent.push(t);
    writes.set(memberId, recent);
    return true;
  };

  const auth = (req, res) => {
    const tok = bearer(req);
    if (!tok) { json(res, 401, { error: "Unauthorized." }); return null; }
    const m = store.memberByToken(tok);
    if (!m) { json(res, 401, { error: "Unauthorized." }); return null; }
    return m;
  };

  const roleOk = (m, ...roles) => roles.includes(m.role);

  const planAuth = (m, plan) => m.role === "owner" || m.role === "admin" || plan.ownerId === m.id;

  const emit = (kind, item) => { for (const c of streams.keys()) send(c, "change", { kind, item }); };

  const guardWrite = (res, m) => {
    if (!canWrite(m.id)) { json(res, 429, { error: "Too many writes." }); return false; }
    return true;
  };

  const handler = async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const p = url.pathname;

    if (req.method === "GET" && p === "/healthz") return json(res, 200, { ok: true });

    if (req.method === "POST" && p === "/v1/join") {
      if (!store.loaded()) return json(res, 503, { error: "Host not initialized." });
      const body = await readBody(req, res);
      if (!body) return;
      const code = String(body.code ?? "");
      const name = String(body.name ?? "").trim();
      if (!code || !name) return json(res, 400, { error: "code and name required." });
      const hit = store.consumeInvite(code);
      if (hit.err === "invalid" || hit.err === "expired" || hit.err === "used") return json(res, 403, { error: "Invalid or expired invite." });
      const { member, token: tok } = store.addMember({ name, role: hit.invite.role });
      const org = store.org();
      emit("members", store.memberPublic(member));
      return json(res, 200, { member: store.memberPublic(member), token: tok, org });
    }

    const m = auth(req, res);
    if (!m) return;

    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) noteLastSeen(m.id);

    if (req.method === "GET" && p === "/v1/state") {
      const body = store.snapshot(m.id);
      const tag = `"${store.stateVersion()}"`;
      if (req.headers["if-none-match"] === tag) return res.writeHead(304, { etag: tag }).end();
      return json(res, 200, body, { etag: tag });
    }

    if (req.method === "GET" && p === "/v1/stream") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      send(res, "state", store.snapshot(m.id));
      const mine = [...streams].filter(([, mid]) => mid === m.id).map(([s]) => s);
      for (const old of mine.slice(0, Math.max(0, mine.length - MAX_STREAMS_PER_MEMBER + 1))) { old.end(); streams.delete(old); }
      streams.set(res, m.id);
      req.on("close", () => streams.delete(res));
      return;
    }

    if (req.method === "PUT" && p === "/v1/org") {
      if (!roleOk(m, "owner", "admin")) return json(res, 403, { error: "Forbidden." });
      if (!guardWrite(res, m)) return;
      const body = await readBody(req, res);
      if (!body) return;
      const org = store.setOrg(body);
      emit("org", org);
      return json(res, 200, { org });
    }

    if (p === "/v1/invites") {
      if (req.method === "GET") {
        if (!roleOk(m, "owner", "admin")) return json(res, 403, { error: "Forbidden." });
        return json(res, 200, { invites: store.invites().map(({ codeHash, ...x }) => x) });
      }
      if (req.method === "POST") {
        if (!roleOk(m, "owner", "admin")) return json(res, 403, { error: "Forbidden." });
        if (!guardWrite(res, m)) return;
        const body = await readBody(req, res);
        if (!body) return;
        const role = body.role;
        if (!ROLES.has(role) || role === "owner") return json(res, 400, { error: "Invalid role." });
        const days = Number(body.days ?? 7);
        const uses = Number(body.uses ?? 1);
        if (!Number.isInteger(days) || days < 1 || days > 365) return json(res, 400, { error: "days must be a whole number from 1 to 365." });
        if (!Number.isInteger(uses) || uses < 1 || uses > 1000) return json(res, 400, { error: "uses must be a whole number from 1 to 1000." });
        const { row, code } = store.createInvite({ role, days, uses, createdBy: m.id });
        emit("invites", { id: row.id, role: row.role });
        const host = `http://${req.headers.host ?? `127.0.0.1:${defaultPort ?? 8791}`}`;
        return json(res, 200, { code, joinUrl: `${host}/v1/join` });
      }
    }

    const invDel = /^\/v1\/invites\/([^/]+)$/.exec(p);
    if (invDel && req.method === "DELETE") {
      if (!roleOk(m, "owner", "admin")) return json(res, 403, { error: "Forbidden." });
      if (!guardWrite(res, m)) return;
      const list = store.invites().filter((x) => x.id !== invDel[1]);
      if (list.length === store.invites().length) return json(res, 404, { error: "Not found." });
      store.saveInvites(list);
      emit("invites", { id: invDel[1], deleted: true });
      return json(res, 200, { ok: true });
    }

    const memPatch = /^\/v1\/members\/([^/]+)$/.exec(p);
    if (memPatch && req.method === "PATCH") {
      if (!roleOk(m, "owner", "admin")) return json(res, 403, { error: "Forbidden." });
      if (!guardWrite(res, m)) return;
      const body = await readBody(req, res);
      if (!body) return;
      const role = body.role;
      if (!ROLES.has(role) || role === "owner") return json(res, 400, { error: "Invalid role." });
      const list = store.members();
      const target = list.find((x) => x.id === memPatch[1]);
      if (!target) return json(res, 404, { error: "Not found." });
      if (target.role === "owner") return json(res, 403, { error: "Forbidden." });
      if (m.role === "admin" && target.role === "owner") return json(res, 403, { error: "Forbidden." });
      target.role = role;
      store.saveMembers(mergePendingLastSeen(list));
      endStreamsFor(target.id);
      emit("members", store.memberPublic(target));
      return json(res, 200, { member: store.memberPublic(target) });
    }

    if (memPatch && req.method === "DELETE") {
      if (!roleOk(m, "owner", "admin")) return json(res, 403, { error: "Forbidden." });
      if (!guardWrite(res, m)) return;
      const list = store.members();
      const target = list.find((x) => x.id === memPatch[1]);
      if (!target) return json(res, 404, { error: "Not found." });
      if (target.role === "owner") return json(res, 403, { error: "Forbidden." });
      if (m.role === "admin" && target.role === "owner") return json(res, 403, { error: "Forbidden." });
      store.saveMembers(mergePendingLastSeen(list.filter((x) => x.id !== target.id)));
      store.removeActivity(target.id);
      endStreamsFor(target.id);
      emit("members", { id: target.id, deleted: true });
      return json(res, 200, { ok: true });
    }

    if (req.method === "POST" && p === "/v1/plans") {
      if (!roleOk(m, "owner", "admin", "member")) return json(res, 403, { error: "Forbidden." });
      if (!guardWrite(res, m)) return;
      const body = await readBody(req, res);
      if (!body) return;
      const title = String(body.title ?? "").trim();
      if (!title) return json(res, 400, { error: "title required." });
      const status = body.status ?? "idea";
      if (!PLAN_STATUS.has(status)) return json(res, 400, { error: "Invalid status." });
      const t = new Date(now()).toISOString();
      const plan = {
        id: id(),
        title,
        body: String(body.body ?? ""),
        status,
        ownerId: m.id,
        assignees: Array.isArray(body.assignees) ? body.assignees : [],
        links: Array.isArray(body.links) ? body.links : [],
        createdAt: t,
        updatedAt: t,
      };
      const list = store.plans();
      list.push(plan);
      store.savePlans(list);
      emit("plans", plan);
      return json(res, 200, { plan });
    }

    const planComments = /^\/v1\/plans\/([^/]+)\/comments$/.exec(p);
    if (planComments) {
      const planId = planComments[1];
      if (req.method !== "POST") return json(res, 405, { error: "Method not allowed." });
      const list = store.plans();
      const plan = list.find((x) => x.id === planId);
      if (!plan) return json(res, 404, { error: "Not found." });
      if (!roleOk(m, "owner", "admin", "member", "viewer")) return json(res, 403, { error: "Forbidden." });
      if (!guardWrite(res, m)) return;
      const body = await readBody(req, res);
      if (!body) return;
      const text = String(body.text ?? "").trim();
      if (!text) return json(res, 400, { error: "text required." });
      const row = { id: id(), planId, authorId: m.id, text, ts: new Date(now()).toISOString() };
      store.appendComment(row);
      emit("comments", row);
      return json(res, 200, { comment: row });
    }

    const planOnly = /^\/v1\/plans\/([^/]+)$/.exec(p);
    if (planOnly) {
      const planId = planOnly[1];
      let list = store.plans();
      let plan = list.find((x) => x.id === planId);

      if (req.method === "PATCH") {
        if (!plan) return json(res, 404, { error: "Not found." });
        if (!planAuth(m, plan)) return json(res, 403, { error: "Forbidden." });
        if (!guardWrite(res, m)) return;
        const body = await readBody(req, res);
        if (!body) return;
        list = store.plans();
        plan = list.find((x) => x.id === planId);
        if (!plan) return json(res, 404, { error: "Not found." });
        if (body.title != null) {
          const title = String(body.title).trim();
          if (!title) return json(res, 400, { error: "title required." });
          plan.title = title;
        }
        if (body.body != null) plan.body = String(body.body);
        if (body.status != null) {
          if (!PLAN_STATUS.has(body.status)) return json(res, 400, { error: "Invalid status." });
          plan.status = body.status;
        }
        if (Array.isArray(body.assignees)) plan.assignees = body.assignees;
        if (Array.isArray(body.links)) plan.links = body.links;
        plan.updatedAt = new Date(now()).toISOString();
        store.savePlans(list);
        emit("plans", plan);
        return json(res, 200, { plan });
      }

      if (req.method === "DELETE") {
        if (!plan) return json(res, 404, { error: "Not found." });
        if (!planAuth(m, plan)) return json(res, 403, { error: "Forbidden." });
        if (!guardWrite(res, m)) return;
        store.savePlans(list.filter((x) => x.id !== planId));
        emit("plans", { id: planId, deleted: true });
        return json(res, 200, { ok: true });
      }
    }

    if (req.method === "PUT" && p === "/v1/activity") {
      if (!roleOk(m, "owner", "admin", "member")) return json(res, 403, { error: "Forbidden." });
      if (!guardWrite(res, m)) return;
      const body = await readBody(req, res);
      if (!body) return;
      const sessions = Array.isArray(body.sessions) ? body.sessions : [];
      const slim = store.setActivity(m.id, sessions);
      emit("activity", { memberId: m.id, sessions: slim });
      return json(res, 200, { sessions: slim });
    }

    if (req.method === "GET" && p === "/v1/context") {
      const text = store.contextMarkdown();
      res.writeHead(200, { "content-type": "text/markdown; charset=utf-8", "cache-control": "no-store" });
      res.end(text);
      return;
    }

    json(res, 404, { error: "Not found." });
  };

  const server = http.createServer((req, res) => { handler(req, res).catch((e) => json(res, e.status ?? 500, { error: e.message })); });
  const ping = setInterval(() => { for (const c of streams.keys()) c.write(`: ping\n\n`); }, 25_000);
  const close = () => new Promise((r) => {
    clearInterval(ping);
    for (const c of streams.keys()) c.end();
    streams.clear();
    server.close(() => r());
  });

  return { server, store, close, dataDir: root };
}

const INVITE_ROLES = new Set(["admin", "member", "viewer"]);

export function initHost(dataDir, { name, ownerName, instructions } = {}) {
  const store = createStore(dataDir);
  const { org, owner, token } = store.init({ name, ownerName, instructions });
  const { code } = store.createInvite({ role: "admin", createdBy: owner.id });
  return { org, owner, token, adminCode: code };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const cmd = process.argv[2];
  const dataDir = process.env.CANOPY_FOREST_DATA ?? platform.dataPath("forest");

  if (cmd === "init") {
    const name = process.argv.find((a, i) => process.argv[i - 1] === "--name") ?? "Team";
    const owner = process.argv.find((a, i) => process.argv[i - 1] === "--owner") ?? "Owner";
    if (createStore(dataDir).loaded() && !process.argv.includes("--force")) { console.error("A Forest already exists here. Pass --force to replace it."); process.exit(1); }
    const { token, adminCode } = initHost(dataDir, { name, ownerName: owner });
    console.log(token);
    console.log(adminCode);
    process.exit(0);
  }

  if (cmd === "invite") {
    const store = createStore(dataDir);
    if (!store.loaded()) { console.error("run init first"); process.exit(1); }
    const roleArg = process.argv.find((a, i) => process.argv[i - 1] === "--role") ?? "member";
    if (!INVITE_ROLES.has(roleArg)) { console.error("--role must be admin, member or viewer"); process.exit(1); }
    const owners = store.members().find((m) => m.role === "owner");
    const { code } = store.createInvite({ role: roleArg, createdBy: owners?.id ?? "cli" });
    console.log(code);
    process.exit(0);
  }

  const port = Number(process.env.PORT ?? 8791);
  const { server } = createHost({ dataDir, port });
  server.listen(port, () => console.log(`Forest on ${port}`));
}
