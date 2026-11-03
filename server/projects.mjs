// Sidebar projects: one per machine, with a name, folder, color, logo, pin and archive state.
// Stored next to canopy.json as projects.json; logos sit in project-logos/. Never touches the folder's files.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { writeAtomic } from "./vault.mjs";
import { platform } from "./platform.mjs";

const MAX_LOGO = 2 * 1024 * 1024;
const MAX_JSON = 100_000;
const MAX_REMOTE_PATH = 260;
const REMOTE_BAD = /["'`$;&|<>^%!()\r\n]/;
const COLORS = new Set(["gray", "blue", "coral", "yellow", "green", "pink", "purple", "teal", "orange"]);
const HEX = /^#[0-9a-fA-F]{6}$/;
const MAX_PROJECTS = 100;
const CREATE_FIELDS = new Set(["name", "host", "folder", "color"]);
const FIELDS = new Set(["id", "name", "folder", "folders", "color", "pinned", "archived", "deleted", "logo"]);
const LOGO_TYPES = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

const fail = (status, message) => Object.assign(new Error(message), { status });

const json = (res, code, obj) => {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
};

const crossSite = (req) => {
  if (!req.headers.origin) return false;
  try { return new URL(req.headers.origin).host !== req.headers.host; } catch { return true; }
};

/** Reads at most `max` bytes. Resolves null after answering 413 when the body is larger. */
const readBody = (req, res, max) => new Promise((resolve) => {
  const declared = Number(req.headers["content-length"]);
  if (declared > max) { json(res, 413, { error: "The request body is too large." }); req.resume(); return resolve(null); }
  const chunks = [];
  let size = 0;
  let over = false;
  req.on("data", (c) => {
    if (over) return;
    size += c.length;
    if (size > max) { over = true; json(res, 413, { error: "The request body is too large." }); return resolve(null); }
    chunks.push(c);
  });
  req.on("end", () => { if (!over) resolve(Buffer.concat(chunks)); });
  req.on("error", () => resolve(null));
});

/** Png, jpeg or webp by magic bytes. Anything else, SVG included, is null. */
export function sniffImage(b) {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

const absolute = (p) => /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("/");

/** Local folders must exist; remote ones are only checked as plain absolute paths, since they can end up in an ssh command line. */
export function cleanFolder(value, local, plat = platform) {
  if (value === null) return null;
  if (typeof value !== "string" || !value.trim()) throw fail(400, "folder must be a path or null.");
  const folder = value.trim();
  if (!absolute(folder)) throw fail(400, "folder must be an absolute path.");
  if (local) {
    if (plat.win && !/^[A-Za-z]:[\\/]/.test(folder)) throw fail(400, "folder must start with a drive letter on this PC.");
    let ok = false;
    try { ok = fs.statSync(folder).isDirectory(); } catch {}
    if (!ok) throw fail(400, "folder must be an existing directory on this PC.");
    return folder;
  }
  if (folder.length > MAX_REMOTE_PATH || REMOTE_BAD.test(folder)) throw fail(400, "folder has characters a remote path cannot use.");
  return folder;
}

const titleCase = (host) => host.toLowerCase().split("-").map((w) => (w === "pc" ? "PC" : w.charAt(0).toUpperCase() + w.slice(1))).join("-");
const slug = (id) => id.replace(/[^A-Za-z0-9_-]/g, "_");

const editorExe = () => {
  const base = process.env.LOCALAPPDATA ?? "";
  return [["code", path.join(base, "Programs", "Microsoft VS Code", "Code.exe")], ["cursor", path.join(base, "Programs", "cursor", "Cursor.exe")]]
    .find(([, exe]) => base && fs.existsSync(exe)) ?? null;
};

const launchDefault = (kind, folder) => {
  if (kind === "reveal") {
    const cmd = process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open";
    return execFile(cmd, [folder], { windowsHide: true }, () => {}).unref();
  }
  const found = editorExe();
  if (!found) throw fail(404, "No editor found.");
  execFile(found[1], [folder], { windowsHide: true }, () => {}).unref();
};

/**
 * One-time import from MonoCode: remote machine names and ssh targets (never the token) and the
 * last opened folder per machine, read from a temp copy of its webview storage.
 * Returns { folders: { HOST: path }, source }.
 */
export function importMonocode({
  machines,
  remoteFile = platform.win ? path.join(process.env.APPDATA ?? "", "com.monocode.desktop", "remote-machines.json") : null,
  storageDir = platform.win ? path.join(platform.appDataBase, "com.monocode.desktop", "EBWebView", "Default", "Local Storage", "leveldb") : null,
}) {
  const folders = {};
  if (!remoteFile && !storageDir) return { folders, source: "defaults" };
  let found = false;
  const local = machines.find((m) => m.local);
  const byEnv = {};
  try {
    const noToken = (k, v) => (k === "token" ? undefined : v);
    for (const r of JSON.parse(fs.readFileSync(remoteFile, "utf8").replace(/^﻿/, ""), noToken)) {
      const name = String(r?.name ?? "").toUpperCase();
      const m = machines.find((x) => x.name === name || (x.ssh && x.ssh === r?.ssh?.target));
      if (m && typeof r.environmentId === "string") byEnv[r.environmentId] = m.name;
    }
  } catch {}
  let tmp;
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "projects-import-"));
    const names = fs.readdirSync(storageDir).filter((n) => /\.(log|ldb)$/.test(n)).sort();
    let latest = null;
    for (const n of names) {
      fs.copyFileSync(path.join(storageDir, n), path.join(tmp, n));
      const text = fs.readFileSync(path.join(tmp, n)).toString("latin1");
      for (const m of text.matchAll(/monocode\.recentProjects[^[]{0,8}(\[\{"path".*?\}\])/gs)) {
        try { latest = JSON.parse(m[1]); } catch {}
      }
    }
    for (const item of latest ?? []) {
      const p = typeof item?.path === "string" ? item.path : "";
      const remote = /^remote:\/\/([^/]+)\/(.+)$/.exec(p);
      const host = remote ? byEnv[remote[1]] : local?.name;
      const folder = remote ? remote[2] : p;
      if (host && folder && !(host in folders)) { folders[host] = folder; found = true; }
    }
  } catch {} finally {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { folders, source: found ? "monocode" : "defaults" };
}

function defaultFolder(machine) {
  if (machine.local) return path.join(os.homedir(), "Documents");
  const user = machine.ssh?.includes("@") ? machine.ssh.split("@")[0] : null;
  return user ? `C:\\Users\\${user}\\Documents` : null;
}

const slashed = (p) => p.replace(/[\\]/g, "/");

/** A machine's home folder, forward slashes: local is this PC's, else machine.home, else C:/Users/<ssh user>. */
export function machineHome(machine, home = platform.home) {
  if (machine.local) return slashed(home);
  if (machine.home) return slashed(machine.home);
  const user = machine.ssh?.includes("@") ? machine.ssh.split("@")[0] : null;
  return user ? `C:/Users/${user}` : null;
}

/** Maps a folder under one machine's home to the same place under another's. Null when it is not under the home. */
export function mapHome(folder, fromHome, toHome) {
  if (!folder || !fromHome || !toHome) return null;
  const f = slashed(folder).replace(/[/]+$/, "");
  const win = /^[A-Za-z]:/.test(fromHome);
  const same = (a, b) => (win ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (same(f, fromHome)) return toHome;
  return f.length > fromHome.length && f[fromHome.length] === "/" && same(f.slice(0, fromHome.length), fromHome) ? toHome + f.slice(fromHome.length) : null;
}

export function createProjects({ file, logosDir = path.join(path.dirname(file), "project-logos"), setup, importer, launch = launchDefault, platformEditor = editorExe }) {
  let state = { version: 1, projects: [], imported: null };
  let unreadable = null;
  let fresh = false;
  try {
    state = { ...state, ...JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")) };
  } catch (err) {
    if (err.code === "ENOENT") fresh = true; else unreadable = err.message;
  }

  const machines = () => setup.get().machines;
  const localHost = () => machines().find((m) => m.local).name;
  const save = () => {
    if (unreadable) throw fail(409, `${file} could not be read (${unreadable}). Fix or remove it, then restart Canopy.`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeAtomic(file, JSON.stringify(state, null, 2) + "\n");
  };

  /** Adds an entry for each configured machine that has none. The first run also imports from MonoCode. */
  function ensure() {
    let changed = false;
    const imported = fresh && importer ? importer({ machines: machines() }) : null;
    if (imported) state.imported = imported.source;
    for (const m of machines()) {
      if (state.projects.some((p) => p.host === m.name)) continue;
      let folder = null;
      for (const cand of [imported?.folders?.[m.name], defaultFolder(m)]) {
        if (!cand) continue;
        try { folder = cleanFolder(cand, m.local); break; } catch {}
      }
      state.projects.push({ id: m.name, host: m.name, name: titleCase(m.name), folder, color: null, logo: null, logoRev: 0, pinned: false, archived: false, deleted: false });
      changed = true;
    }
    fresh = false;
    if (changed) { try { save(); } catch {} }
  }

  /** Every machine's folder for a project: its own, the ones set by hand, and the rest mapped by home folder. */
  const foldersOf = (p) => {
    const from = machines().find((m) => m.name === p.host);
    const out = {};
    for (const m of machines()) {
      const mapped = m === from || !p.folder ? null : mapHome(p.folder, machineHome(from, os.homedir()), machineHome(m, os.homedir()));
      if (mapped) out[m.name] = mapped;
    }
    Object.assign(out, p.folders);
    if (p.folder) out[p.host] = p.folder;
    return out;
  };

  const view = () => {
    ensure();
    const local = localHost();
    return {
      local,
      imported: state.imported,
      editor: platformEditor()?.[0] ?? null,
      projects: state.projects.filter((p) => !p.deleted && machines().some((m) => m.name === p.host)).map((p) => ({ ...p, folders: foldersOf(p), isLocal: p.host === local })),
    };
  };

  function patch(body) {
    ensure();
    for (const k of Object.keys(body)) if (!FIELDS.has(k)) throw fail(400, `Unknown field ${k}.`);
    if (typeof body.id !== "string") throw fail(400, "id must be a string.");
    const p = state.projects.find((x) => x.id === body.id);
    if (!p) throw fail(404, "No such project.");
    const next = { ...p };
    if ("name" in body) {
      if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 60 || /[\u0000-\u001f]/.test(body.name)) throw fail(400, "name must be 1 to 60 characters.");
      next.name = body.name.trim();
    }
    if ("folder" in body) next.folder = cleanFolder(body.folder, p.host === localHost());
    if ("folders" in body) {
      const f = body.folders;
      if (!f || typeof f !== "object" || Array.isArray(f)) throw fail(400, "folders must be an object of machine to path.");
      next.folders = {};
      for (const [host, value] of Object.entries(f)) {
        const m = machines().find((x) => x.name === host);
        if (!m) throw fail(400, `${host} is not a configured machine.`);
        if (value !== null) next.folders[host] = cleanFolder(value, m.local);
      }
    }
    if ("color" in body) {
      if (body.color !== null && !(typeof body.color === "string" && (COLORS.has(body.color) || HEX.test(body.color)))) throw fail(400, "color must be a swatch name, a #rrggbb value or null.");
      next.color = body.color;
    }
    for (const k of ["pinned", "archived", "deleted"]) {
      if (k in body) {
        if (typeof body[k] !== "boolean") throw fail(400, `${k} must be true or false.`);
        next[k] = body[k];
      }
    }
    if ("logo" in body) {
      if (body.logo !== null) throw fail(400, "logo can only be cleared here; upload an image instead.");
      removeLogo(p);
      next.logo = null;
      next.logoRev = (p.logoRev ?? 0) + 1;
    }
    Object.assign(p, next);
    save();
    return view();
  }

  /** Adds a project on a configured machine. The name, folder and color go through the same checks as an edit. */
  function create(body) {
    ensure();
    for (const k of Object.keys(body)) if (!CREATE_FIELDS.has(k)) throw fail(400, `Unknown field ${k}.`);
    if (typeof body.host !== "string" || !machines().some((m) => m.name === body.host)) throw fail(400, "host must be a configured machine.");
    if (state.projects.length >= MAX_PROJECTS) throw fail(409, `At most ${MAX_PROJECTS} projects.`);
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 60 || /[\u0000-\u001f]/.test(body.name)) throw fail(400, "name must be 1 to 60 characters.");
    if (typeof body.folder !== "string") throw fail(400, "folder must be a path.");
    const color = body.color ?? null;
    if (color !== null && !(typeof color === "string" && (COLORS.has(color) || HEX.test(color)))) throw fail(400, "color must be a swatch name, a #rrggbb value or null.");
    const folder = cleanFolder(body.folder, body.host === localHost());
    const id = `p-${randomBytes(4).toString("hex")}`;
    state.projects.push({ id, host: body.host, name: body.name.trim(), folder, color, logo: null, logoRev: 0, pinned: false, archived: false, deleted: false });
    save();
    return view();
  }

  function removeLogo(p) {
    if (p.logo) fs.rmSync(path.join(logosDir, path.basename(p.logo)), { force: true });
  }

  function setLogo(id, bytes) {
    ensure();
    const p = state.projects.find((x) => x.id === id);
    if (!p) throw fail(404, "No such project.");
    const ext = sniffImage(bytes);
    if (!ext) throw fail(415, "The logo must be a PNG, JPEG or WebP image.");
    const name = `${slug(p.id)}.${ext}`;
    fs.mkdirSync(logosDir, { recursive: true });
    removeLogo(p);
    fs.writeFileSync(path.join(logosDir, name), bytes);
    p.logo = name;
    p.logoRev = (p.logoRev ?? 0) + 1;
    save();
    return view();
  }

  async function route(req, res, url) {
    const m = /^\/api\/projects(?:\/([^/]+)(?:\/(logo|reveal|editor))?)?$/.exec(url.pathname);
    if (!m) return false;
    const id = m[1] ? decodeURIComponent(m[1]) : null;
    const sub = m[2];
    try {
      if (req.method === "GET" && !id) { json(res, 200, view()); return true; }
      if (req.method === "GET" && sub === "logo") {
        ensure();
        const p = state.projects.find((x) => x.id === id && !x.deleted);
        const ext = p?.logo ? path.extname(p.logo).slice(1) : "";
        if (!LOGO_TYPES[ext]) { res.writeHead(404); res.end(); return true; }
        const bytes = fs.readFileSync(path.join(logosDir, path.basename(p.logo)));
        res.writeHead(200, { "content-type": LOGO_TYPES[ext], "content-length": bytes.length, "x-content-type-options": "nosniff", "cache-control": "no-cache", "content-security-policy": "default-src 'none'; sandbox" });
        res.end(bytes);
        return true;
      }
      if (req.method === "GET") { res.writeHead(404); res.end(); return true; }
      if (crossSite(req)) { res.writeHead(403); res.end(); return true; }
      if (req.method === "POST" && !id) {
        const raw = await readBody(req, res, MAX_JSON);
        if (!raw) return true;
        let body = null;
        try { body = JSON.parse(raw.toString("utf8")); } catch {}
        if (!body || typeof body !== "object" || Array.isArray(body)) throw fail(400, "The request body is not valid JSON.");
        json(res, 200, create(body));
        return true;
      }
      if (req.method === "PUT" && !id) {
        const raw = await readBody(req, res, MAX_JSON);
        if (!raw) return true;
        let body = null;
        try { body = JSON.parse(raw.toString("utf8")); } catch {}
        if (!body || typeof body !== "object" || Array.isArray(body)) throw fail(400, "The request body is not valid JSON.");
        json(res, 200, patch(body));
        return true;
      }
      if (req.method === "PUT" && sub === "logo") {
        const raw = await readBody(req, res, MAX_LOGO);
        if (!raw) return true;
        json(res, 200, setLogo(id, raw));
        return true;
      }
      if (req.method === "POST" && (sub === "reveal" || sub === "editor")) {
        ensure();
        const p = state.projects.find((x) => x.id === id && !x.deleted);
        if (!p) throw fail(404, "No such project.");
        if (p.host !== localHost()) throw fail(409, "Only available for projects on this PC.");
        if (!p.folder || !fs.existsSync(p.folder)) throw fail(409, "The project folder is missing.");
        launch(sub === "reveal" ? "reveal" : "editor", p.folder);
        json(res, 200, { ok: true });
        return true;
      }
      res.writeHead(405); res.end();
    } catch (err) {
      json(res, err.status ?? 500, { error: err.message });
    }
    return true;
  }

  return { route, view, file };
}
