import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fail as httpFail } from "./http.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RESERVED = new Set(["CON", "PRN", "AUX", "NUL", ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`), ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`)]);
const IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const MAX_FILE = 20 * 1024 * 1024;
const MAX_MSG = 50 * 1024 * 1024;
const MAX_FILES = 20;
const STAGING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export const LIMITS = { MAX_FILE, MAX_MSG, MAX_FILES };

export function sanitizeName(raw) {
  if (typeof raw !== "string" || !raw.trim()) throw httpFail(400, "name is required");
  let name = raw.replace(/[\0-\x1f]/g, "").replace(/\\/g, "/").split("/").pop() ?? "";
  name = name.replace(/[\\/:*?"<>|]/g, "").replace(/^\.+/, "").replace(/[.\s]+$/, "").slice(0, 120);
  if (!name) throw httpFail(400, "bad name");
  const base = name.replace(/\.[^.]*$/, "").toUpperCase();
  if (RESERVED.has(base)) name = `_${name}`;
  return name;
}

/** On-disk filename; commas break Codex `-i` parsing. */
export function storageFileName(displayName) {
  return displayName.replace(/,/g, "_");
}

export function isImageMime(mime) {
  return IMAGE_MIME.has(String(mime || "").toLowerCase());
}

export function kindOf(mime) {
  return isImageMime(mime) ? "image" : "file";
}

function metaPath(root, attId) {
  return path.join(root, attId, ".meta.json");
}

function readMeta(root, attId) {
  const p = metaPath(root, attId);
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; }
}

function writeMeta(root, attId, meta) {
  fs.mkdirSync(path.join(root, attId), { recursive: true });
  fs.writeFileSync(metaPath(root, attId), JSON.stringify(meta));
}

function chatRoot(store, chatId) {
  return chatId ? path.join(store.root, chatId) : path.join(store.root, "_staging");
}

function attRoot(store, chatId, attId) {
  return path.join(chatRoot(store, chatId), attId);
}

function safeUnder(parent, target) {
  const a = path.resolve(parent);
  const b = path.resolve(target);
  return b === a || b.startsWith(a + path.sep);
}

/** Streams the request body up to maxBytes; calls cb(Buffer) or 413. */
export function readStreamUpload(req, res, maxBytes, cb) {
  const chunks = [];
  let size = 0;
  let over = false;
  const deny = (status, message) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: message }));
  };
  req.on("data", (c) => {
    if (over) return;
    size += c.length;
    if (size > maxBytes) { over = true; deny(413, "file too large"); return; }
    chunks.push(c);
  });
  req.on("end", () => { if (!over) cb(Buffer.concat(chunks)); });
  req.on("error", () => { if (!over) deny(400, "upload failed"); });
}

export function createAttachmentStore({ root, sessions }) {
  fs.mkdirSync(root, { recursive: true });

  function sweepStaging() {
    const staging = path.join(root, "_staging");
    if (!fs.existsSync(staging)) return;
    const now = Date.now();
    for (const attId of fs.readdirSync(staging)) {
      if (!UUID.test(attId)) continue;
      const meta = readMeta(staging, attId);
      if (!meta?.created) continue;
      if (now - Date.parse(meta.created) > STAGING_MAX_AGE_MS) remove(attId, null, true);
    }
  }
  sweepStaging();

  function publicOf(meta) {
    return { id: meta.id, name: meta.name, mime: meta.mime, size: meta.size, kind: meta.kind };
  }

  function upload({ name, mime, chatId, body }) {
    const display = sanitizeName(name);
    const stored = storageFileName(display);
    const attId = randomUUID();
    const staging = !chatId;
    if (chatId && sessions && !sessions.has(chatId)) throw httpFail(404, "unknown chat");
    const base = attRoot({ root }, staging ? null : chatId, attId);
    if (!safeUnder(chatRoot({ root }, staging ? null : chatId), base)) throw httpFail(400, "bad path");
    if (body.length > MAX_FILE) throw httpFail(413, "file too large");
    fs.mkdirSync(base, { recursive: true });
    const file = path.join(base, stored);
    const tmp = path.join(base, `.${randomUUID()}.part`);
    fs.writeFileSync(tmp, body);
    if (fs.statSync(tmp).size !== body.length) { fs.rmSync(tmp, { force: true }); throw httpFail(400, "upload incomplete"); }
    fs.renameSync(tmp, file);
    const meta = { id: attId, name: display, stored, mime: mime || "application/octet-stream", size: body.length, kind: kindOf(mime), chatId: staging ? null : chatId, used: false, reserved: false, created: new Date().toISOString(), file };
    writeMeta(staging ? path.join(root, "_staging") : path.join(root, chatId), attId, meta);
    return publicOf(meta);
  }

  function find(attId, chatHint) {
    if (!UUID.test(attId)) return null;
    if (chatHint !== undefined) {
      const folder = chatRoot({ root }, chatHint);
      const meta = readMeta(folder, attId);
      if (meta) return { meta, chatKey: chatHint, folder };
      return null;
    }
    const chats = fs.existsSync(root) ? fs.readdirSync(root).filter((d) => d !== "_staging" && fs.statSync(path.join(root, d)).isDirectory()) : [];
    for (const chat of ["_staging", ...chats]) {
      const folder = path.join(root, chat);
      const meta = readMeta(folder, attId);
      if (meta) return { meta, chatKey: chat === "_staging" ? null : chat, folder };
    }
    return null;
  }

  function findInChat(chatId, attId) {
    return find(attId, chatId === null ? null : chatId);
  }

  function absPath(hit) {
    const stored = hit.meta.stored ?? storageFileName(hit.meta.name);
    const file = hit.meta.file || path.join(hit.folder, hit.meta.id, stored);
    if (!fs.existsSync(file)) {
      const alt = path.join(hit.folder, hit.meta.id, stored);
      if (fs.existsSync(alt)) return alt;
    }
    return file;
  }

  function remove(attId, chatId, silent) {
    const hit = find(attId, chatId ?? undefined);
    if (!hit) { if (!silent) throw httpFail(404, "unknown attachment"); return; }
    if (chatId && hit.chatKey !== chatId) throw httpFail(404, "unknown attachment");
    if (hit.meta.used) throw httpFail(400, "attachment already used");
    if (hit.meta.reserved) throw httpFail(400, "attachment is queued");
    fs.rmSync(path.join(hit.folder, attId), { recursive: true, force: true });
  }

  function setReserved(chatId, attIds, reserved) {
    const folder = chatRoot({ root }, chatId);
    for (const attId of attIds) {
      const meta = readMeta(folder, attId);
      if (meta) { meta.reserved = reserved; writeMeta(folder, attId, meta); }
    }
  }

  function moveStagingToChat(attIds, chatId) {
    const destRoot = path.join(root, chatId);
    fs.mkdirSync(destRoot, { recursive: true });
    const moved = [];
    for (const attId of attIds) {
      const hit = findInChat(null, attId);
      if (!hit || hit.chatKey !== null) throw httpFail(400, "unknown attachment id");
      const src = path.join(hit.folder, attId);
      const dst = path.join(destRoot, attId);
      fs.renameSync(src, dst);
      hit.meta.chatId = chatId;
      const stored = hit.meta.stored ?? storageFileName(hit.meta.name);
      hit.meta.file = path.join(dst, stored);
      writeMeta(destRoot, attId, hit.meta);
      moved.push(publicOf(hit.meta));
    }
    return moved;
  }

  function resolveIds(chatId, attIds) {
    if (!Array.isArray(attIds) || attIds.length > MAX_FILES) throw httpFail(400, "too many attachments");
    let total = 0;
    const out = [];
    for (const attId of attIds) {
      if (!UUID.test(attId)) throw httpFail(400, "unknown attachment id");
      const hit = findInChat(chatId, attId);
      if (!hit || hit.chatKey !== chatId) throw httpFail(400, "unknown attachment id");
      if (hit.meta.used) throw httpFail(400, "attachment already used");
      total += hit.meta.size;
      if (total > MAX_MSG) throw httpFail(400, "attachments exceed message limit");
      out.push({ ...hit.meta, abs: absPath(hit) });
    }
    return out;
  }

  /** Resolve once for send/queue; reserves ids until markUsed clears reservation. */
  function packForSend(chatId, text, attIds) {
    const body = (text || "").trim();
    const ids = Array.isArray(attIds) ? attIds : [];
    const resolved = [];
    const pub = [];
    const okIds = [];
    for (const attId of ids) {
      if (!UUID.test(attId)) throw httpFail(400, "unknown attachment id");
      const hit = findInChat(chatId, attId);
      if (!hit || hit.chatKey !== chatId) throw httpFail(400, "unknown attachment id");
      if (hit.meta.used) throw httpFail(400, "attachment already used");
      const abs = absPath(hit);
      if (!fs.existsSync(abs)) continue;
      resolved.push({ ...hit.meta, abs });
      pub.push(publicOf(hit.meta));
      okIds.push(attId);
    }
    if (okIds.length) setReserved(chatId, okIds, true);
    let total = resolved.reduce((n, r) => n + r.size, 0);
    if (total > MAX_MSG) {
      setReserved(chatId, okIds, false);
      throw httpFail(400, "attachments exceed message limit");
    }
    return { text: body, resolved, ids: okIds, pub };
  }

  function markUsed(chatId, attIds) {
    const folder = path.join(root, chatId);
    for (const attId of attIds) {
      const meta = readMeta(folder, attId);
      if (meta) { meta.used = true; meta.reserved = false; writeMeta(folder, attId, meta); }
    }
  }

  function deleteChatFolder(chatId) {
    const folder = path.join(root, chatId);
    if (fs.existsSync(folder)) fs.rmSync(folder, { recursive: true, force: true });
  }

  function serve(chatId, attId) {
    const hit = findInChat(chatId, attId);
    if (!UUID.test(attId)) throw httpFail(404, "unknown attachment");
    if (!hit || hit.chatKey !== chatId) throw httpFail(404, "unknown attachment");
    const file = absPath(hit);
    if (!fs.existsSync(file)) throw httpFail(404, "file missing");
    const st = fs.statSync(file);
    const lstat = fs.lstatSync(file);
    if (!lstat.isFile()) throw httpFail(404, "file missing");
    const mime = isImageMime(hit.meta.mime) ? hit.meta.mime : "application/octet-stream";
    return { file, mime, size: st.size, name: hit.meta.name, inline: isImageMime(hit.meta.mime) };
  }

  function copyChatFolder(fromId, toId) {
    const src = path.join(root, fromId);
    if (!fs.existsSync(src)) return;
    const dst = path.join(root, toId);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.cpSync(src, dst, { recursive: true });
    for (const attId of fs.readdirSync(dst)) {
      if (!UUID.test(attId)) continue;
      const meta = readMeta(dst, attId);
      if (!meta) continue;
      const stored = meta.stored ?? storageFileName(meta.name);
      meta.chatId = toId;
      meta.used = false;
      meta.reserved = false;
      meta.file = path.join(dst, attId, stored);
      writeMeta(dst, attId, meta);
    }
  }

  const chatDir = (chatId) => path.join(root, chatId);

  return { upload, remove, find, findInChat, resolveIds, packForSend, markUsed, moveStagingToChat, deleteChatFolder, copyChatFolder, serve, sweepStaging, publicOf, setReserved, chatDir };
}
