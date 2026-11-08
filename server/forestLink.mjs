// Member link to a Forest: local /api/forest routes, activity push, and context cache.
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { writeAtomic } from "./jsonFile.mjs";
import { repoRoot } from "./contentProject.mjs";
import { fail } from "./http.mjs";
const DEBOUNCE_MS = 5000;
const CONTEXT_TTL_MS = 60_000;
const BACKOFF_MIN = 1000;
const BACKOFF_MAX = 60_000;
const CLIP = 300;
const MAX_BODY = 256 * 1024;
const IDLE_MS = 60_000;
const HOST_TIMEOUT_MS = 15_000;
const lastSegment = (p) => String(p).split(/[\/]/).filter(Boolean).pop() ?? null;
// The shared project a chat belongs to: its repo folder (a worktree maps to its main repo), else its own folder name.
const shareKey = (ses) => {
  if (!ses.cwd) return ses.project;
  try { const root = repoRoot(ses.cwd); if (root) return lastSegment(root); } catch { /* */ }
  return ses.project;
};
const PROXY = /^\/api\/forest\/(plans(?:\/.*)?|org|invites(?:\/.*)?|members(?:\/[^/]+)?)$/;

export function createForestLink({ file, fetchImpl = globalThis.fetch, now = Date.now, hostTimeoutMs = HOST_TIMEOUT_MS } = {}) {
  const dir = path.dirname(file);
  const contextFile = path.join(dir, "forest-context.md");
  let link = null;
  let diskStale = true;

  function readLink() {
    try {
      const j = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
      return j?.hostUrl && j?.token ? j : null;
    } catch (err) {
      return err.code === "ENOENT" ? null : null;
    }
  }

  function linked() {
    if (diskStale) {
      link = fs.existsSync(file) ? readLink() : null;
      diskStale = false;
    }
    return link;
  }

  let hostState = null;
  let streamReq = null;
  let streamRes = null;
  let backoff = BACKOFF_MIN;
  let streamTimer = null;
  let contextCache = { text: null, at: 0 };
  let lastSummaries = null;
  let pushTimer = null;
  let lastPushedNonEmpty = true; // unknown after a start: push one empty snapshot so the host clears stale rows
  let closed = false;

  function writeLink(obj) {
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
    writeAtomic(file, JSON.stringify(obj, null, 2) + "\n");
    try { fs.chmodSync(file, 0o600); } catch { /* Windows */ }
    link = obj;
    diskStale = false;
  }

  function removeLink() {
    if (!fs.existsSync(file)) { link = null; diskStale = false; return; }
    fs.copyFileSync(file, `${file}.bak`);
    fs.unlinkSync(file);
    link = null;
    hostState = null;
    diskStale = false;
  }

  function resetHostCaches() {
    hostState = null;
    contextCache = { text: null, at: 0 };
    lastPushedNonEmpty = true;
    try {
      if (fs.existsSync(contextFile)) fs.unlinkSync(contextFile);
      if (fs.existsSync(`${contextFile}.bak`)) fs.unlinkSync(`${contextFile}.bak`);
    } catch { /* */ }
  }

  function hostBase() {
    const lk = linked();
    if (!lk?.hostUrl) throw fail(409, "Not linked to a Forest.");
    return lk.hostUrl.replace(/\/$/, "") + "/";
  }

  async function hostFetch(pathname, { method = "GET", body, accept = "application/json" } = {}) {
    const url = new URL(pathname.replace(/^\//, ""), hostBase());
    const headers = { authorization: `Bearer ${linked().token}`, accept };
    const init = { method, headers, redirect: "error", signal: AbortSignal.timeout(hostTimeoutMs) };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    let res;
    let raw;
    try {
      res = await fetchImpl(url, init);
      raw = await res.text();
    } catch (err) {
      throw fail(502, `Forest host unreachable: ${err?.message ?? err}`);
    }
    if (!res.ok) {
      let msg = res.statusText;
      try { msg = JSON.parse(raw)?.error ?? msg; } catch { /* plain text */ }
      throw fail(res.status, msg);
    }
    if (accept.includes("text/markdown") || accept.includes("text/plain")) return { status: res.status, raw, data: raw };
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
    return { status: res.status, raw, data };
  }

  function slimSession(ses) {
    const prompt = typeof ses.ask === "string" ? ses.ask.slice(0, CLIP) : "";
    return {
      sessionId: ses.session_id,
      project: ses.project ?? null,
      title: String(ses.ask || ses.session_id || "").slice(0, CLIP),
      status: ses.status,
      tool: ses.current_tool?.name ?? null,
      prompt,
      agent: ses.model ?? null,
      updatedAt: ses.last_seen,
    };
  }

  function activityBody(summaries) {
    const allow = new Set(linked()?.shareProjects ?? []);
    const sessions = [];
    for (const ses of Object.values(summaries ?? {})) {
      if (!ses || !(allow.has(ses.project) || allow.has(shareKey(ses)))) continue;
      sessions.push(slimSession(ses));
    }
    sessions.sort((a, b) => Date.parse(b.updatedAt ?? 0) - Date.parse(a.updatedAt ?? 0));
    return { sessions: sessions.slice(0, 50) };
  }

  // A failed push retries after twice the last wait, up to BACKOFF_MAX.
  let pushWait = DEBOUNCE_MS;
  function schedulePush() {
    if (pushTimer) return;
    pushTimer = setTimeout(() => {
      pushTimer = null;
      flushActivity().then(() => { pushWait = DEBOUNCE_MS; }, () => {
        pushWait = Math.min(pushWait * 2, BACKOFF_MAX);
        if (!closed) schedulePush();
      });
    }, pushWait);
    pushTimer.unref?.();
  }

  async function flushActivity() {
    if (!linked() || !lastSummaries) return;
    const body = activityBody(lastSummaries);
    if (!body.sessions.length && !lastPushedNonEmpty) return;
    await hostFetch("/v1/activity", { method: "PUT", body });
    lastPushedNonEmpty = body.sessions.length > 0;
  }

  function noteEvent(_ev, sessionSummaries) {
    if (!linked()) return;
    lastSummaries = sessionSummaries;
    schedulePush();
  }

  function feedSse(buf, onData) {
    const parts = buf.split("\n\n");
    const rest = parts.pop() ?? "";
    for (const block of parts) {
      if (!block.trim()) continue;
      let event = "message";
      let data = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data = line.slice(5).trim();
      }
      if (data) onData(event, data);
    }
    return rest;
  }

  function scheduleReconnect() {
    streamReq = null;
    streamRes = null;
    if (closed || streamTimer || !linked()) return;
    const wait = backoff;
    backoff = Math.min(backoff * 2, BACKOFF_MAX);
    streamTimer = setTimeout(() => {
      streamTimer = null;
      openStream();
    }, wait);
    streamTimer.unref?.();
  }

  function openStream() {
    const lk = linked();
    if (!lk || streamReq || closed) return;
    const url = new URL("v1/stream", hostBase());
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request(url, { headers: { authorization: `Bearer ${lk.token}`, accept: "text/event-stream" } }, (res) => {
      streamRes = res;
      if (res.statusCode !== 200) {
        streamRes = null;
        scheduleReconnect();
        res.resume();
        return;
      }
      backoff = BACKOFF_MIN;
      let pending = "";
      let idle = null;
      const arm = () => {
        clearTimeout(idle);
        idle = setTimeout(() => res.destroy(), IDLE_MS);
        idle.unref?.();
      };
      arm();
      const onStreamEnd = () => {
        clearTimeout(idle);
        if (streamRes !== res) return;
        streamRes = null;
        streamReq = null;
        scheduleReconnect();
      };
      res.on("data", (chunk) => {
        arm();
        pending += chunk.toString();
        pending = feedSse(pending, (event, data) => {
          try {
            const parsed = JSON.parse(data);
            if (event === "state") hostState = parsed;
            else if (event === "change") refreshState().catch(() => {});
          } catch { /* ignore */ }
        });
      });
      for (const ev of ["end", "error", "close", "aborted"]) res.on(ev, onStreamEnd);
    });
    const onReqEnd = () => {
      if (streamReq !== req) return;
      streamRes = null;
      streamReq = null;
      scheduleReconnect();
    };
    req.on("error", onReqEnd);
    streamReq = req;
    req.end();
  }

  function connect() {
    closed = false;
    if (!linked()) return;
    refreshState().catch(() => {});
    lastSummaries ??= {};
    schedulePush();
    openStream();
  }

  function close() {
    closed = true;
    if (streamTimer) { clearTimeout(streamTimer); streamTimer = null; }
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
    if (streamReq) { streamReq.destroy(); streamReq = null; }
    if (streamRes) { streamRes.destroy(); streamRes = null; }
    backoff = BACKOFF_MIN;
  }

  async function refreshState() {
    if (!linked()) return null;
    const { data } = await hostFetch("/v1/state");
    hostState = data;
    return data;
  }

  async function context() {
    if (!linked()) return "";
    const t = now();
    if (contextCache.text != null && t - contextCache.at < CONTEXT_TTL_MS) return contextCache.text;
    try {
      const { raw } = await hostFetch("/v1/context", { accept: "text/markdown, text/plain, */*" });
      fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(contextFile)) fs.copyFileSync(contextFile, `${contextFile}.bak`);
      fs.writeFileSync(contextFile, raw);
      contextCache = { text: raw, at: t };
      return raw;
    } catch {
      try {
        const text = fs.readFileSync(contextFile, "utf8");
        contextCache = { text, at: t };
        return text;
      } catch {
        return "";
      }
    }
  }

  async function readJsonBody(req, res, readBody) {
    return new Promise((resolve) => {
      res.once?.("close", () => resolve(undefined));
      readBody(req, res, (b) => resolve(b));
    });
  }

  function statusView() {
    const lk = linked();
    if (!lk) return { linked: false };
    const { token, ...rest } = lk;
    return { linked: true, ...rest, state: hostState };
  }

  async function handle(req, res, url, { json, readBody }) {
    const { pathname } = url;
    if (!pathname.startsWith("/api/forest")) return false;
    const done = (p) => p.catch((err) => json(res, err.status ?? 500, { error: err.message }));

    if (pathname === "/api/forest" && req.method === "GET") {
      done(Promise.resolve(statusView()).then((v) => json(res, 200, v)));
      return true;
    }

    if (pathname === "/api/forest/context" && req.method === "GET") {
      done(context().then((text) => {
        if (!text) { res.writeHead(204); res.end(); return; }
        res.writeHead(200, { "content-type": "text/markdown; charset=utf-8", "cache-control": "no-store" });
        res.end(text);
      }));
      return true;
    }

    if (pathname === "/api/forest/join" && req.method === "POST") {
      done((async () => {
        const body = await readJsonBody(req, res, readBody);
        if (body === undefined) return;
        const hostUrl = typeof body.hostUrl === "string" ? body.hostUrl.trim().replace(/\/$/, "") : "";
        const code = typeof body.code === "string" ? body.code.trim() : "";
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!hostUrl || !code || !name) throw fail(400, "hostUrl, code and name are required.");
        let joinUrl;
        try { joinUrl = new URL("v1/join", hostUrl + "/"); } catch { /* */ }
        if (!joinUrl || !/^https?:$/.test(joinUrl.protocol)) throw fail(400, "hostUrl must be an http(s) URL.");
        let jr;
        let jraw;
        try {
          jr = await fetchImpl(joinUrl, {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({ code, name }),
            redirect: "error",
            signal: AbortSignal.timeout(hostTimeoutMs),
          });
          jraw = await jr.text();
        } catch (err) {
          throw fail(502, `Forest host unreachable: ${err?.message ?? err}`);
        }
        if (!jr.ok) {
          let msg = jr.statusText;
          try { msg = JSON.parse(jraw)?.error ?? msg; } catch { /* */ }
          throw fail(jr.status, msg);
        }
        let data = null;
        try { data = JSON.parse(jraw); } catch { /* */ }
        if (typeof data?.token !== "string" || !data.token) throw fail(502, "Forest host reply had no token.");
        close();
        resetHostCaches();
        writeLink({
          hostUrl,
          token: data.token,
          memberId: data.member?.id,
          orgName: data.org?.name ?? "",
          shareProjects: [],
        });
        connect();
        json(res, 200, statusView());
      })());
      return true;
    }

    if (pathname === "/api/forest" && req.method === "DELETE") {
      done(Promise.resolve().then(() => {
        close();
        resetHostCaches();
        removeLink();
        json(res, 200, { linked: false });
      }));
      return true;
    }

    if (pathname === "/api/forest/share" && req.method === "PUT") {
      done((async () => {
        const lk = linked();
        if (!lk) throw fail(409, "Not linked to a Forest.");
        const body = await readJsonBody(req, res, readBody);
        if (body === undefined) return;
        const projects = body.projects;
        if (!Array.isArray(projects) || !projects.every((p) => typeof p === "string")) throw fail(400, "projects must be a string array.");
        writeLink({ ...lk, shareProjects: [...new Set(projects.map((p) => p.trim()).filter(Boolean))] });
        await flushActivity().catch(() => {});
        json(res, 200, statusView());
      })());
      return true;
    }

    const proxied = PROXY.exec(pathname);
    if (proxied && linked()) {
      const tail = proxied[1];
      const hostPath = `/v1/${tail}`;
      done((async () => {
        let body;
        if (req.method !== "GET" && req.method !== "HEAD") {
          body = await readJsonBody(req, res, readBody);
          if (body === undefined) return;
        }
        const { status, data } = await hostFetch(hostPath, { method: req.method, body });
        json(res, status, data);
      })());
      return true;
    }

    if (pathname.startsWith("/api/forest") && proxied && !linked()) {
      done(Promise.reject(fail(409, "Not linked to a Forest.")));
      return true;
    }

    return false;
  }

  return { handle, noteEvent, connect, close, context, linked, flushActivity };
}
