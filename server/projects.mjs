// Sidebar projects: one per machine, with a name, folder, color, logo, pin and archive state.
// Stored next to canopy.json as projects.json; logos sit in project-logos/. Never touches the folder's files.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { writeAtomic } from "./jsonFile.mjs";
import { crossSite } from "./httpGuard.mjs";
import { fail } from "./http.mjs";
import { platform } from "./platform.mjs";
import { branches, checkout } from "./gitBranch.mjs";
import { foremanAccounts, foremanAccount, foremanFile } from "./foremanAccounts.mjs";
import { foremanSkills } from "./foremanSkills.mjs";

const MAX_LOGO = 2 * 1024 * 1024;
const MAX_JSON = 100_000;
const MAX_REMOTE_PATH = 260;
const REMOTE_BAD = /["'`$;&|<>^%!()\r\n]/;
const COLORS = new Set(["gray", "blue", "coral", "yellow", "green", "pink", "purple", "teal", "orange"]);
const HEX = /^#[0-9a-fA-F]{6}$/;
const MAX_PROJECTS = 100;
const CREATE_FIELDS = new Set(["name", "host", "folder", "color", "topic"]);
const FIELDS = new Set(["id", "name", "folder", "folders", "color", "pinned", "archived", "deleted", "logo"]);
const LOGO_TYPES = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

const json = (res, code, obj) => {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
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

/** A topic's default keywords: the words of the project name. */
const nameWords = (name) => [...new Set(name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3))];

/** The keywords a topic project matches chats on: trimmed, de-duplicated, never empty (the name's words fill in). */
function cleanTopic(topic, name) {
  if (topic === undefined || topic === null) return null;
  const list = topic.keywords;
  if (typeof topic !== "object" || Array.isArray(topic) || !Array.isArray(list) || list.length > 20 || list.some((w) => typeof w !== "string" || w.trim().length > 40 || /[\u0000-\u001f]/.test(w))) throw fail(400, "topic keywords must be a list of up to 20 words.");
  const keywords = list.map((w) => w.trim()).filter((w, i, all) => w && all.findIndex((x) => x.toLowerCase() === w.toLowerCase()) === i);
  return { keywords: keywords.length ? keywords : nameWords(name) };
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

/** [name, file, leading args] for VS Code or Cursor on this OS, or null. On macOS the app is opened through open -a. */
export const editorExe = ({ plat = platform, env = process.env, exists = fs.existsSync } = {}) => {
  const p = plat.path;
  if (plat.mac) {
    const apps = [["code", "Visual Studio Code.app"], ["cursor", "Cursor.app"]];
    for (const [name, app] of apps) for (const dir of ["/Applications", p.join(plat.home, "Applications")]) {
      if (exists(p.join(dir, app))) return [name, "open", ["-a", p.join(dir, app)]];
    }
    return null;
  }
  const dirs = [env.LOCALAPPDATA && p.join(env.LOCALAPPDATA, "Programs"), env.ProgramFiles || "C:\\Program Files"].filter(Boolean);
  const found = plat.win
    ? [["code", "Microsoft VS Code", "Code.exe"], ["cursor", "cursor", "Cursor.exe"]].flatMap(([name, sub, exe]) => dirs.map((d) => [name, p.join(d, sub, exe)]))
    : [["code", "/usr/bin/code"], ["code", "/snap/bin/code"], ["cursor", "/usr/bin/cursor"]];
  const hit = found.find(([, file]) => exists(file));
  return hit ? [hit[0], hit[1], []] : null;
};

const launchDefault = (kind, folder) => {
  if (kind === "reveal") {
    return execFile(platform.fileManager, [folder], { windowsHide: true }, () => {}).unref();
  }
  const found = editorExe();
  if (!found) throw fail(404, "No editor found.");
  execFile(found[1], [...found[2], folder], { windowsHide: true }, () => {}).unref();
};

const keyOf = (p) => {
  const f = p.replace(/\\/g, "/").replace(/\/+$/, "") || "/";
  return /^[A-Za-z]:/.test(f) ? f.toLowerCase() : f;
};
const baseOf = (p) => p.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() || p;
const STR_LIST = String.raw`\[(?:"(?:[^"\\]|\\.)*"(?:,"(?:[^"\\]|\\.)*")*)?\]`;
const OBJ_LIST = String.raw`\[\{"path".*?\}\]`;
const importCache = new Map();

/** Count, newest mtime of a MonoCode storage directory and of the machines file; null when unreadable. */
const stampOf = (dir, extra) => {
  try {
    const names = fs.readdirSync(dir).filter((n) => /\.(log|ldb)$/.test(n));
    const newest = Math.max(0, ...names.map((n) => fs.statSync(path.join(dir, n)).mtimeMs));
    const remote = extra && fs.existsSync(extra) ? fs.statSync(extra).mtimeMs : 0;
    return `${names.length}:${newest}:${remote}`;
  } catch { return null; }
};

/**
 * Import from MonoCode: its project rail (recent projects in rail order, minus archived ones) and
 * the remote machine names behind them, read from a temp copy of its webview storage. Never reads the token.
 * Returns { entries: [{ host, folder }], source, cached }. The result is reused while the storage files are unchanged.
 */
export function importMonocode({
  machines,
  remoteFile = platform.monocodeImport().remoteFile,
  storageDir = platform.monocodeImport().storageDir,
}) {
  const entries = [];
  if (!remoteFile && !storageDir) return { entries, source: "defaults", cached: false };
  const stamp = stampOf(storageDir, remoteFile);
  const cacheKey = `${storageDir}|${remoteFile}|${machines.map((m) => m.name + m.ssh).join(",")}`;
  const hit = importCache.get(cacheKey);
  if (stamp && hit?.stamp === stamp) return { ...hit.result, cached: true };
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
    const latest = {};
    const wanted = { recent: ["monocode.recentProjects", OBJ_LIST], order: ["monocode.projectRailOrder", STR_LIST], archived: ["monocode.archivedProjects", OBJ_LIST] };
    for (const n of names) {
      fs.copyFileSync(path.join(storageDir, n), path.join(tmp, n));
      const text = fs.readFileSync(path.join(tmp, n)).toString("latin1");
      for (const [k, [key, list]] of Object.entries(wanted)) {
        for (const m of text.matchAll(new RegExp(`${key.replace(/\./g, "\\.")}[^\\[]{0,8}(${list})`, "gs"))) {
          try { latest[k] = JSON.parse(m[1]); } catch {}
        }
      }
    }
    const pathOf = (x) => (typeof x === "string" ? x : typeof x?.path === "string" ? x.path : "");
    const archived = new Set((latest.archived ?? []).map((x) => keyOf(pathOf(x))));
    const recent = (latest.recent ?? []).map(pathOf).filter(Boolean);
    const rank = new Map((latest.order ?? []).map((x, i) => [keyOf(x), i]));
    const ordered = recent.map((p, i) => ({ p, i })).sort((a, b) => (rank.get(keyOf(a.p)) ?? 1e6 + a.i) - (rank.get(keyOf(b.p)) ?? 1e6 + b.i));
    const seen = new Set();
    for (const { p } of ordered) {
      const remote = /^remote:\/\/([^/]+)\/(.+)$/.exec(p);
      const host = remote ? byEnv[remote[1]] : local?.name;
      const folder = remote ? remote[2] : p;
      const k = `${host}|${keyOf(folder)}`;
      if (!host || !folder || archived.has(keyOf(p)) || seen.has(k)) continue;
      seen.add(k);
      entries.push({ host, folder: folder.replace(/\\/g, "/").replace(/\/+$/, "") || "/" });
    }
  } catch {} finally {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }
  const result = { entries, source: entries.length ? "monocode" : "defaults", cached: false };
  if (stamp) importCache.set(cacheKey, { stamp, result });
  return result;
}

function defaultFolder(machine) {
  if (machine.local) return path.join(os.homedir(), "Documents");
  if (machine.home) return `${slashed(machine.home).replace(/\/+$/, "")}/Documents`;
  const user = machine.ssh?.includes("@") ? machine.ssh.split("@")[0] : null;
  return user ? `C:\\Users\\${user}\\Documents` : null;
}

const slashed = (p) => p.replace(/[\\]/g, "/");
const trimmed = (p) => {
  const t = slashed(p).replace(/\/+$/, "");
  return /^[A-Za-z]:$/.test(t) ? `${t}/` : t || "/";
};

/** A machine's home folder, forward slashes: local is this PC's, else machine.home, else C:/Users/<ssh user>. */
export function machineHome(machine, home = platform.home) {
  if (machine.local) return trimmed(home);
  if (machine.home) return trimmed(machine.home);
  const user = machine.ssh?.includes("@") ? machine.ssh.split("@")[0] : null;
  return user ? `C:/Users/${user}` : null;
}

/** Maps a folder under one machine's home to the same place under another's. Null when it is not under the home. */
export function mapHome(folder, fromHome, toHome) {
  if (!folder || !fromHome || !toHome) return null;
  const f = slashed(folder).replace(/[/]+$/, "");
  const win = /^[A-Za-z]:/.test(fromHome);
  const same = (a, b) => (win ? a.toLowerCase() === b.toLowerCase() : a === b);
  const from = fromHome.replace(/\/+$/, "");
  const to = toHome.replace(/\/+$/, "");
  if (same(f, from)) return toHome;
  return f.length > from.length && f[from.length] === "/" && same(f.slice(0, from.length), from) ? to + f.slice(from.length) : null;
}

export function createProjects({ file, logosDir = path.join(path.dirname(file), "project-logos"), setup, importer, launch = launchDefault, platformEditor = editorExe }) {
  let state = { version: 1, projects: [], imported: null };
  let unreadable = null;
  try {
    state = { ...state, ...JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")) };
  } catch (err) {
    if (err.code !== "ENOENT") unreadable = err.message;
  }

  const machines = () => setup.get().machines;
  const localHost = () => machines().find((m) => m.local).name;
  let version = 0;
  const save = () => {
    version++;
    if (unreadable) throw fail(409, `${file} could not be read (${unreadable}). Fix or remove it, then restart Canopy.`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeAtomic(file, JSON.stringify(state, null, 2) + "\n");
  };

  let rails = new Map();
  /** MonoCode's rail label: the folder name, plus the machine for a folder on another PC. */
  const monoName = (host, folder) => (baseOf(folder) + (host === localHost() ? "" : ` on ${host}`)).slice(0, 60);

  /**
   * Adds a project for each folder on MonoCode's rail that has none, then a plain entry for each
   * machine that has no project at all. MonoCode's order is kept in `rails` for the list.
   */
  const live = () => state.projects.filter((p) => !p.deleted).length;

  function ensure() {
    let changed = false;
    const imported = importer ? importer({ machines: machines() }) : null;
    if (imported && state.imported !== imported.source) { state.imported = imported.source; changed = true; }
    rails = new Map();
    (imported?.entries ?? []).forEach(({ host, folder }, i) => {
      const k = keyOf(folder);
      // The id comes from the rail entry, so a project whose folder was changed by hand is still found by it.
      const id = `mc-${createHash("sha1").update(`${host}|${k}`).digest("hex").slice(0, 8)}`;
      let p = state.projects.find((x) => x.id === id || (x.host === host && x.folder && keyOf(x.folder) === k));
      if (!p) {
        if (live() >= MAX_PROJECTS) return;
        p = { id, host, name: monoName(host, folder), folder, color: null, logo: null, logoRev: 0, pinned: false, archived: false, deleted: false, monocode: true };
        state.projects.push(p);
        changed = true;
      } else if (!p.monocode) {
        Object.assign(p, { monocode: true }, p.id === p.host && { name: monoName(host, folder) });
        changed = true;
      }
      rails.set(p.id, i);
    });
    for (const m of machines()) {
      if (state.projects.some((p) => p.host === m.name)) continue;
      let folder = null;
      try { folder = defaultFolder(m) && cleanFolder(defaultFolder(m), m.local); } catch {}
      state.projects.push({ id: m.name, host: m.name, name: titleCase(m.name), folder, color: null, logo: null, logoRev: 0, pinned: false, archived: false, deleted: false });
      changed = true;
    }
    if (changed) { try { save(); } catch {} }
  }

  /** Every machine's folder for a project: its own, the ones set by hand, and the rest mapped by home folder. */
  const foldersOf = (p) => {
    const from = machines().find((m) => m.name === p.host);
    const out = {};
    for (const m of p.monocode ? [] : machines()) {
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
      projects: state.projects.filter((p) => !p.deleted && machines().some((m) => m.name === p.host))
        .sort((a, b) => (rails.get(a.id) ?? 1e6) - (rails.get(b.id) ?? 1e6)).map((p) => ({ ...p, folders: foldersOf(p), isLocal: p.host === local })),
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
    const i = state.projects.indexOf(p);
    state.projects[i] = next;
    try { save(); } catch (err) { state.projects[i] = p; throw err; }
    return view();
  }

  /** Adds a project on a configured machine. The name, folder and color go through the same checks as an edit. */
  function create(body) {
    ensure();
    for (const k of Object.keys(body)) if (!CREATE_FIELDS.has(k)) throw fail(400, `Unknown field ${k}.`);
    if (typeof body.host !== "string" || !machines().some((m) => m.name === body.host)) throw fail(400, "host must be a configured machine.");
    if (live() >= MAX_PROJECTS) throw fail(409, `At most ${MAX_PROJECTS} projects.`);
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 60 || /[\u0000-\u001f]/.test(body.name)) throw fail(400, "name must be 1 to 60 characters.");
    const hasFolder = body.folder !== undefined && body.folder !== null && body.folder !== "";
    if (hasFolder && typeof body.folder !== "string") throw fail(400, "folder must be a path.");
    const color = body.color ?? null;
    if (color !== null && !(typeof color === "string" && (COLORS.has(color) || HEX.test(color)))) throw fail(400, "color must be a swatch name, a #rrggbb value or null.");
    const folder = hasFolder ? cleanFolder(body.folder, body.host === localHost()) : null;
    const topic = cleanTopic(body.topic, body.name.trim()) ?? (folder ? null : { keywords: nameWords(body.name.trim()) });
    if (topic && !topic.keywords.length) throw fail(400, "topic keywords need at least one word of 3 or more letters.");
    const id = `p-${randomBytes(4).toString("hex")}`;
    state.projects.push({ id, host: body.host, name: body.name.trim(), folder, ...(topic && { topic }), color, logo: null, logoRev: 0, pinned: false, archived: false, deleted: false });
    try { save(); } catch (err) { state.projects.pop(); throw err; }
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

  function localProject(id) {
    ensure();
    const p = state.projects.find((x) => x.id === id && !x.deleted);
    if (!p) throw fail(404, "No such project.");
    if (p.host !== localHost()) throw fail(409, "Only available for projects on this PC.");
    if (!p.folder || !fs.existsSync(p.folder)) throw fail(409, "The project folder is missing.");
    return p;
  }

  async function route(req, res, url) {
    if (req.method === "GET" && /^\/api\/projects\/foreman-(accounts|account|file|skills)$/.test(url.pathname)) {
      if (crossSite(req)) { res.writeHead(403); res.end(); return true; }
      const q = (k) => url.searchParams.get(k);
      const kind = url.pathname.slice("/api/projects/foreman-".length);
      const body = kind === "accounts" ? foremanAccounts(q("folder"))
        : kind === "account" ? foremanAccount(q("folder"))
        : kind === "file" ? foremanFile(q("folder"), q("path"))
        : foremanSkills();
      if (!body) { res.writeHead(404); res.end(); return true; }
      json(res, 200, body);
      return true;
    }
    const m = /^\/api\/projects(?:\/([^/]+)(?:\/(logo|reveal|editor|branches))?)?$/.exec(url.pathname);
    if (!m) return false;
    const sub = m[2];
    try {
      let id = null;
      try { id = m[1] ? decodeURIComponent(m[1]) : null; } catch { throw fail(400, "Bad project id."); }
      if (req.method === "GET" && !id) { json(res, 200, view()); return true; }
      if (req.method === "GET" && sub === "logo") {
        ensure();
        const p = state.projects.find((x) => x.id === id && !x.deleted);
        const ext = p?.logo ? path.extname(p.logo).slice(1) : "";
        if (!LOGO_TYPES[ext]) { res.writeHead(404); res.end(); return true; }
        let bytes;
        try { bytes = fs.readFileSync(path.join(logosDir, path.basename(p.logo))); } catch { res.writeHead(404); res.end(); return true; }
        res.writeHead(200, { "content-type": LOGO_TYPES[ext], "content-length": bytes.length, "x-content-type-options": "nosniff", "cache-control": "no-cache", "content-security-policy": "default-src 'none'; sandbox" });
        res.end(bytes);
        return true;
      }
      if (req.method === "GET" && sub === "branches") {
        json(res, 200, await branches(localProject(id).folder));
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
      if (req.method === "POST" && sub === "branches") {
        const raw = await readBody(req, res, MAX_JSON);
        if (!raw) return true;
        let body = null;
        try { body = JSON.parse(raw.toString("utf8")); } catch {}
        if (!body || typeof body !== "object" || Array.isArray(body)) throw fail(400, "The request body is not valid JSON.");
        json(res, 200, await checkout(localProject(id).folder, body.branch));
        return true;
      }
      if (req.method === "POST" && (sub === "reveal" || sub === "editor")) {
        const p = localProject(id);
        // MonoCode imports store forward slashes, which explorer.exe does not read; normalize gives the OS form.
        launch(sub === "reveal" ? "reveal" : "editor", platform.path.normalize(p.folder));
        json(res, 200, { ok: true });
        return true;
      }
      res.writeHead(405); res.end();
    } catch (err) {
      json(res, err.status ?? 500, { error: err.message });
    }
    return true;
  }

  return { route, view, file, version: () => version };
}
