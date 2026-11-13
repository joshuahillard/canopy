import fs from "node:fs";
import { crossSite } from "./httpGuard.mjs";
import { json } from "./http.mjs";
import { readStreamUpload, LIMITS } from "./attachments.mjs";

export function contentDispositionHeader(inline, name) {
  const ascii = name.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_") || "file";
  const enc = encodeURIComponent(name).replace(/['()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).replace(/\*/g, "%2A");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${enc}`;
}

export function createAttachmentRoutes({ attachments, sessions, deviceOf }) {
  return function attachmentRoute(req, res, pathname, url) {
    if (!pathname.startsWith("/api/attachments") && !/^\/api\/sessions\/[^/]+\/attachments\//.test(pathname)) return false;
    if (crossSite(req)) { res.writeHead(403); res.end(); return true; }

    const del = /^\/api\/attachments\/([^/]+)$/.exec(pathname);
    if (del && req.method === "DELETE") {
      try {
        const attId = decodeURIComponent(del[1]);
        const chat = url.searchParams.get("chat") || null;
        attachments.remove(attId, chat);
        res.writeHead(204); res.end();
      } catch (err) { json(res, err.status ?? 500, { error: err.message }); }
      return true;
    }

    const get = /^\/api\/sessions\/([^/]+)\/attachments\/([^/]+)$/.exec(pathname);
    if (get && req.method === "GET") {
      try {
        const chatId = decodeURIComponent(get[1]);
        const attId = decodeURIComponent(get[2]);
        const hit = attachments.serve(chatId, attId);
        res.writeHead(200, {
          "content-type": hit.mime,
          "content-length": hit.size,
          "content-disposition": contentDispositionHeader(hit.inline, hit.name),
          "x-content-type-options": "nosniff",
        });
        fs.createReadStream(hit.file).pipe(res);
      } catch (err) { json(res, err.status ?? 500, { error: err.message }); }
      return true;
    }

    if (pathname === "/api/attachments" && req.method === "POST") {
      const name = url.searchParams.get("name");
      const chat = url.searchParams.get("chat") || "";
      const mime = req.headers["content-type"] || "application/octet-stream";
      readStreamUpload(req, res, LIMITS.MAX_FILE, (body) => {
        try {
          const chatId = chat.trim() || null;
          if (chatId && !sessions.has(chatId)) return json(res, 404, { error: "unknown chat" });
          const info = attachments.upload({ name: name || "", mime, chatId, body });
          json(res, 201, info);
        } catch (err) { json(res, err.status ?? 500, { error: err.message }); }
      });
      return true;
    }
    return false;
  };
}
