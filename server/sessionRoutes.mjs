import { deleteChat } from "./chatDelete.mjs";
import { sharedConnectors } from "./connectors/index.mjs";
import { json, readBody } from "./http.mjs";
import { crossSite } from "./httpGuard.mjs";

export function createSessionRoutes({ sessions, handoff, setup, deviceOf, shownSessions, claudeConfig, history, settle, forgetChat, setOverride, localName }) {
  function configRoute(req, res, pathname) {
    if (!claudeConfig) return false;
    const reply = (p) => p.then((v) => json(res, 200, v), (err) => json(res, err.status ?? 500, { error: err.message }));
    const { method } = req;
    let m;
    if (pathname === "/api/config/plugins" && method === "GET") { reply(claudeConfig.plugins()); return true; }
    if ((m = /^\/api\/config\/plugins\/([^/]+)\/([^/]+)$/.exec(pathname)) && method === "POST") {
      try { reply(claudeConfig.pluginAction(decodeURIComponent(m[1]), m[2])); } catch { json(res, 400, { error: "bad id" }); }
      return true;
    }
    if (pathname === "/api/config/mcp" && method === "GET") { reply(Promise.resolve().then(() => claudeConfig.mcp())); return true; }
    if (pathname === "/api/config/mcp" && method === "POST") {
      readBody(req, res, (b) => reply(claudeConfig.mcpAdd(b.name, b.config)));
      return true;
    }
    if ((m = /^\/api\/config\/mcp\/([^/]+)$/.exec(pathname)) && method === "DELETE") {
      try { reply(claudeConfig.mcpRemove(decodeURIComponent(m[1]))); } catch { json(res, 400, { error: "bad name" }); }
      return true;
    }
    return false;
  }

  function sessionRoute(req, res, pathname) {
    const m = /^\/api\/sessions(?:\/([^/]+)(?:\/(send|permission|stop|archive|unarchive|transfer))?)?$/.exec(pathname);
    if (!m) return false;
    let id = m[1];
    if (id !== undefined) { try { id = decodeURIComponent(id); } catch { json(res, 400, { error: "bad id" }); return true; } }
    const action = m[2];
    const run = (code, fn) => {
      try { json(res, code, fn()); } catch (err) { json(res, err.status ?? 500, { error: err.message }); }
    };
    // Another device's connector keys load on demand; a chat it starts waits for them so the child gets them.
    const warm = (device) => (device && device !== "local" ? sharedConnectors({ extraDir: setup.get().connectorsDir }).ready(device).catch(() => {}) : Promise.resolve());
    const deviceOfChat = () => { try { return sessions.info(id).device; } catch { return null; } };
    const { method } = req;
    if (id === "handoff" && !action && method === "POST") {
      readBody(req, res, (b) => handoff(b).then((v) => json(res, 200, v), (err) => json(res, err.status ?? 500, { error: err.message, code: err.code })));
      return true;
    }
    if (id === undefined) {
      if (method === "POST") { const device = deviceOf(req, res); readBody(req, res, (b) => warm(device).then(() => run(201, () => sessions.create({ ...b, device })))); }
      else if (method === "GET") run(200, () => ({ sessions: shownSessions() }));
      else return false;
    } else if (!action) {
      if (method === "GET") run(200, () => sessions.get(id));
      else if (method === "DELETE") {
        try { sessions.remove(id); res.writeHead(204); res.end(); } catch (err) { json(res, err.status ?? 500, { error: err.message }); }
      } else if (method === "PATCH") readBody(req, res, (b) => run(200, () => sessions.update(id, b)));
      else return false;
    } else if (method !== "POST") return false;
    else if (action === "send") readBody(req, res, (b) => warm(deviceOfChat()).then(() => run(202, () => sessions.send(id, b.text, { steer: b.steer === true }))));
    else if (action === "transfer") readBody(req, res, (b) => warm(deviceOfChat()).then(() => run(201, () => sessions.transfer(id, b))));
    else if (action === "permission") readBody(req, res, (b) => run(200, () => { sessions.permission(id, b.requestId, !!b.allow, b.message); return { ok: true }; }));
    else run(200, () => (action === "stop" ? sessions.stop(id) : action === "unarchive" ? sessions.unarchive(id) : sessions.archive(id)));
    return true;
  }

  function handleChatsProject(req, res, pathname) {
    if (pathname === "/api/chats/project" && req.method === "POST") return crossSite(req) ? (res.writeHead(403), res.end(), true) : (readBody(req, res, (b) => { try { setOverride(b); json(res, 200, { ok: true }); } catch (err) { json(res, err.status ?? 500, { error: err.message }); } }), true);
    return false;
  }

  function handleChatsDelete(req, res, pathname) {
    if (pathname === "/api/chats/delete" && req.method === "POST") return crossSite(req) ? (res.writeHead(403), res.end(), true) : (readBody(req, res, (b) => {
      try {
        if (typeof b.key === "string" && history.isDeleted(b.key)) return json(res, 200, { ok: true, removed: [], key: b.key });
        const r = deleteChat({ key: b.key, state: settle(), sessions, localName: localName() });
        if (r.key) forgetChat(r.key);
        json(res, 200, r);
      } catch (err) { json(res, err.status ?? 500, { error: err.message }); }
    }), true);
    return false;
  }

  return { configRoute, sessionRoute, handleChatsProject, handleChatsDelete };
}
