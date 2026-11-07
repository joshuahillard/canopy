import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { boardRoute, isKanban, parseBoard, serializeBoard, sha1 } from "./board.mjs";
import { pullBoard } from "./pullWork.mjs";
import { chatKeysOf, normalizeAuto, syncAutoBoards, safeFolder } from "./autoBoards.mjs";
import { crossSite } from "./httpGuard.mjs";

const NO_VAULT = "No vault linked. Pick one in Settings.";
const SKIP_DIRS = new Set(["node_modules"]);
const MAX_FILE = 2 * 1024 * 1024;
const INDEX_TTL = 30_000;

const json = (res, code, obj) => {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
};

// Resolves to the parsed object, or null after it already answered with an error.
const readBody = (req, res) => new Promise((resolve) => {
  const chunks = [];
  let size = 0;
  let over = false;
  req.on("data", (c) => {
    if (over) return;
    size += c.length;
    if (size > 1_000_000) { over = true; json(res, 413, { error: "The request body is too large." }); resolve(null); return; }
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
});

const fail = (status, message) => Object.assign(new Error(message), { status });

// With expectVersion, re-hashes the file before every rename attempt and returns false if it changed.
export function writeAtomic(file, text, expectVersion) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text);
  return renameRetry(tmp, file, expectVersion == null ? null : () => sha1(fs.readFileSync(file)) === expectVersion);
}

// Windows refuses to rename over a file another process has open. Wait a little and try again; on failure drop the temp file.
export const RENAME_RETRY = new Set(["EPERM", "EACCES", "EBUSY"]);
function renameRetry(tmp, file, unchanged) {
  for (let i = 0; ; i++) {
    if (unchanged && !unchanged()) { fs.rmSync(tmp, { force: true }); return false; }
    try { fs.renameSync(tmp, file); return true; } catch (err) {
      if (i >= 4 || !RENAME_RETRY.has(err.code)) { fs.rmSync(tmp, { force: true }); throw err; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * 2 ** i);
    }
  }
}

function realOf(p) {
  let cur = p;
  while (!fs.existsSync(cur)) {
    const up = path.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return path.join(fs.realpathSync.native(cur), path.relative(cur, p));
}

function defaultObsidianConfig() {
  if (process.env.OBSIDIAN_CONFIG) return process.env.OBSIDIAN_CONFIG;
  if (process.platform === "win32") return path.join(process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "obsidian", "obsidian.json");
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Application Support", "obsidian", "obsidian.json");
  return path.join(os.homedir(), ".config", "obsidian", "obsidian.json");
}

function frontmatterOf(text) {
  const m = /^﻿?\s*---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  return m ? { fm: m[1], body: text.slice(m[0].length) } : { fm: "", body: text };
}

function titleAndAliases(fm, file) {
  const unq = (s) => s.trim().replace(/^["']|["']$/g, "");
  const title = (/^title:\s*(.+)$/m.exec(fm)?.[1] && unq(/^title:\s*(.+)$/m.exec(fm)[1])) || path.basename(file, ".md");
  const aliases = [];
  const inline = /^aliases:\s*\[(.*)\]\s*$/m.exec(fm);
  if (inline) aliases.push(...inline[1].split(",").map(unq).filter(Boolean));
  else {
    const block = /^aliases:\s*\r?\n((?:\s*-\s.*\r?\n?)+)/m.exec(fm);
    if (block) aliases.push(...block[1].split(/\r?\n/).map((l) => l.replace(/^\s*-\s*/, "")).map(unq).filter(Boolean));
  }
  return { title, aliases };
}

// List names of an Obsidian Kanban board (archive excluded), or null for a plain note.
const kanbanLists = (text) => (isKanban(text) ? parseBoard(text).lists.map((l) => l.title) : null);

const hitOf = (n, snippet) => n.kanban
  ? { path: n.path, title: n.title, snippet: `Kanban board: ${n.kanban.join(", ") || "no lists"}`, mtime: n.mtime, kanban: true }
  : { path: n.path, title: n.title, snippet, mtime: n.mtime };

function snippetAt(text, idx, len) {
  const start = Math.max(0, idx - 60);
  const s = text.slice(start, idx + len + 60)
    .replace(/%% kanban:settings[\s\S]*/, "").replace(/\[([^\]\n]*)\]\([^)\s]*\)?/g, "$1").replace(/[a-z]+=[^\s)]*\)/gi, "")
    .replace(/- \[[ xX]\] |\*\*|#{1,6} |\[\[|\]\]|%%|`+/g, "").replace(/\s+/g, " ").trim();
  return (start > 0 ? "..." : "") + s + (idx + len + 60 < text.length ? "..." : "");
}

const STORAGE_IDS = new Set(["icloud", "gdrive", "dropbox", "onedrive", "local"]);

/** What to create for a first-run choice: the vault to link, folders, and starter files. */
export function scaffoldPlan({ id, path: root } = {}) {
  const inFolder = id === "obsidian" || id === "folder";
  if (!inFolder && !STORAGE_IDS.has(id)) throw fail(400, "Unknown storage choice.");
  if (typeof root !== "string" || !path.isAbsolute(root)) throw fail(400, "The folder must be an absolute path.");
  const base = inFolder ? "Canopy/" : "";
  const vaultPath = inFolder ? root : path.join(root, "Canopy");
  const boardsFolder = base + "Boards", notesFolder = base + "Chats";
  const board = [
    "---", "title: Getting Started", "aliases: [Getting Started]", "kanban-plugin: basic", "---", "",
    "## To do", "", "- [ ] Start a chat from New chat", "- [ ] Watch the agent tree while it works", "- [ ] Open the Inbox", "", "",
    "## Doing", "", "", "",
    "## Done", "", "**Complete**", "", "",
    "%% kanban:settings", "```", '{"kanban-plugin":"basic"}', "```", "%%", "",
  ].join("\n");
  const readme = [
    "---", "title: Canopy", "aliases: [Canopy]", "---", "",
    "# Canopy", "",
    "- Boards: your Kanban boards. Getting Started is the first one.",
    "- Chats: notes Canopy saves from your chats.", "",
  ].join("\n");
  return {
    vault: { path: vaultPath, boardsFolder, notesFolder, defaultBoard: `${boardsFolder}/Getting Started.md` },
    dirs: [boardsFolder, notesFolder],
    files: [{ rel: `${boardsFolder}/Getting Started.md`, text: board }, { rel: `${base}README.md`, text: readme }],
  };
}

/** Writes the plan without an agent. Skips files that exist; returns the rels it wrote. */
export function writeScaffold(plan) {
  const root = path.resolve(plan.vault.path);
  const inside = (rel) => {
    const abs = path.resolve(root, rel);
    const r = path.relative(root, abs);
    if (!r || r.startsWith("..") || path.isAbsolute(r)) throw fail(400, "The path must stay inside the folder.");
    const real = path.relative(realRoot, realOf(abs));
    if (!real || real.startsWith("..") || path.isAbsolute(real)) throw fail(400, "The path must stay inside the folder.");
    return abs;
  };
  fs.mkdirSync(root, { recursive: true });
  const realRoot = fs.realpathSync.native(root);
  for (const d of plan.dirs) fs.mkdirSync(inside(d), { recursive: true });
  const wrote = [];
  for (const f of plan.files) {
    const abs = inside(f.rel);
    if (fs.existsSync(abs)) continue;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    writeAtomic(abs, f.text);
    wrote.push(f.rel);
  }
  return wrote;
}

export function createVault({ configFile, obsidianConfig } = {}) {
  let config = { path: null, boardsFolder: "Canopy/Boards", notesFolder: "Canopy/Chats", defaultBoard: null };
  try { config = { ...config, ...JSON.parse(fs.readFileSync(configFile, "utf8")) }; } catch {}
  let index = null;
  let files = null;

  const saveConfig = () => {
    fs.mkdirSync(path.dirname(configFile), { recursive: true });
    writeAtomic(configFile, JSON.stringify(config, null, 2));
  };

  const memFile = path.join(path.dirname(configFile), "auto-boards.json");
  // Auto boards stay off for new links, but a vault that already has auto-board memory keeps getting them until the user turns them off.
  const wasWriting = () => {
    try { const m = JSON.parse(fs.readFileSync(memFile, "utf8")); return !!m?.__set && (!m.__root || m.__root === path.resolve(config.path ?? "")); } catch { return false; }
  };
  const auto = () => {
    const saved = config.autoBoards ?? {};
    let cfg;
    try { cfg = normalizeAuto(saved); } catch { cfg = normalizeAuto({}); }
    if (saved.enabled === undefined && wasWriting()) cfg.enabled = true;
    return cfg;
  };

  const vaultOk = () => !!config.path && fs.existsSync(config.path) && fs.statSync(config.path).isDirectory();

  const view = () => {
    const ok = vaultOk();
    const out = { path: config.path, name: config.path ? path.basename(config.path) : null, ok, boardsFolder: config.boardsFolder, notesFolder: config.notesFolder, defaultBoard: config.defaultBoard, autoBoards: auto() };
    if (config.path && !ok) out.error = "The linked vault folder does not exist.";
    return out;
  };

  const resolve = (rel) => {
    if (typeof rel !== "string" || !rel || path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel) || rel.startsWith("\\")) throw fail(400, "The path must be relative to the vault.");
    const root = path.resolve(config.path);
    const abs = path.resolve(root, rel);
    const inside = path.relative(root, abs);
    if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) throw fail(400, "The path must stay inside the vault.");
    if (inside.split(path.sep).some((seg) => seg.toLowerCase().startsWith(".obsidian"))) throw fail(400, "The path cannot touch the .obsidian folder.");
    if (!abs.toLowerCase().endsWith(".md")) throw fail(400, "The path must be a .md file.");
    const real = path.relative(fs.realpathSync.native(root), realOf(abs));
    if (!real || real.startsWith("..") || path.isAbsolute(real)) throw fail(400, "The path must stay inside the vault.");
    return abs;
  };

  // The file list is walked at most once per INDEX_TTL; a write through Canopy calls invalidate() to see it at once.
  const allMarkdown = () => {
    if (files && files.root === config.path && Date.now() - files.at < INDEX_TTL) return files.list;
    const root = path.resolve(config.path);
    const out = [];
    const walk = (dir) => {
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) walk(abs);
        else if (e.isFile() && e.name.toLowerCase().endsWith(".md")) {
          let st;
          try { st = fs.statSync(abs); } catch { continue; }
          out.push({ path: path.relative(root, abs).split(path.sep).join("/"), abs, mtime: st.mtimeMs, size: st.size });
        }
      }
    };
    walk(root);
    files = { root: config.path, at: Date.now(), list: out };
    return out;
  };

  // Notes whose mtime and size did not change are reused, so a rebuild reads only changed files.
  const getIndex = () => {
    const list = allMarkdown();
    if (index && index.list === list) return index.notes;
    const prev = new Map(index?.root === config.path ? index.notes.map((n) => [n.path, n]) : []);
    const notes = [];
    for (const f of list) {
      if (f.size >= MAX_FILE) continue;
      const old = prev.get(f.path);
      if (old && old.mtime === f.mtime && old.size === f.size) { notes.push(old); continue; }
      let text;
      try { text = fs.readFileSync(f.abs, "utf8"); } catch { continue; }
      const { fm, body } = frontmatterOf(text);
      notes.push({ path: f.path, mtime: f.mtime, size: f.size, text, body, kanban: kanbanLists(text), ...titleAndAliases(fm, f.path) });
    }
    index = { root: config.path, list, notes };
    return notes;
  };
  const invalidate = () => { files = null; };

  function search(q, limit) {
    const notes = getIndex();
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) {
      return [...notes].sort((a, b) => b.mtime - a.mtime).slice(0, limit).map((n) => hitOf(n, snippetAt(n.body, 0, 0)));
    }
    const hits = [];
    for (const n of notes) {
      const head = [n.title, ...n.aliases].join(" ").toLowerCase();
      const all = head + " " + n.text.toLowerCase();
      if (!terms.every((t) => all.includes(t))) continue;
      const lowBody = n.body.toLowerCase();
      const at = terms.map((t) => lowBody.indexOf(t)).find((i) => i >= 0) ?? 0;
      hits.push({ rank: terms.every((t) => head.includes(t)) ? 0 : 1, n, snippet: snippetAt(n.body, at, terms[0].length) });
    }
    hits.sort((a, b) => a.rank - b.rank || b.n.mtime - a.n.mtime);
    return hits.slice(0, limit).map((h) => hitOf(h.n, h.snippet));
  }

  function mentions(key, id) {
    const needles = [key, id, key && "chat=" + encodeURIComponent(key)].filter(Boolean);
    if (!needles.length) return [];
    const own = auto().folder + "/";
    const out = [];
    for (const n of getIndex()) {
      if (n.path.startsWith(own)) continue;
      const hit = needles.map((s) => [s, n.text.indexOf(s)]).find(([, i]) => i >= 0);
      if (hit) out.push({ path: n.path, title: n.title, snippet: snippetAt(n.text, hit[1], hit[0].length) });
    }
    return out;
  }

  function known() {
    try {
      const data = JSON.parse(fs.readFileSync(obsidianConfig ?? defaultObsidianConfig(), "utf8"));
      return Object.values(data.vaults ?? {}).filter((v) => v?.path).map((v) => ({ path: v.path, name: path.basename(v.path), open: !!v.open }));
    } catch {
      return [];
    }
  }

  async function putConfig(req, res) {
    const body = await readBody(req, res);
    if (!body) return;
    const next = { ...config };
    if ("path" in body) {
      if (body.path === null || body.path === "") next.path = null;
      else if (typeof body.path !== "string" || !fs.existsSync(body.path) || !fs.statSync(body.path).isDirectory()) return json(res, 400, { error: "That vault path is not an existing folder." });
      else next.path = path.resolve(body.path);
    }
    for (const k of ["boardsFolder", "notesFolder"]) {
      if (!(k in body)) continue;
      if (!safeFolder(body[k])) return json(res, 400, { error: `${k} must be a relative folder without "..".` });
      next[k] = body[k].replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    }
    if ("defaultBoard" in body) {
      if (body.defaultBoard !== null && (typeof body.defaultBoard !== "string" || !safeFolder(body.defaultBoard) || !body.defaultBoard.endsWith(".md"))) return json(res, 400, { error: "defaultBoard must be a vault path ending in .md." });
      next.defaultBoard = body.defaultBoard;
    }
    if ("autoBoards" in body) {
      try { next.autoBoards = normalizeAuto(body.autoBoards, auto()); } catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (next.path !== config.path) invalidate();
    config = next;
    saveConfig();
    json(res, 200, view());
  }

  async function writeNote(req, res) {
    const body = await readBody(req, res);
    if (!body) return;
    if (typeof body.content !== "string") return json(res, 400, { error: "The note content is missing." });
    const abs = resolve(body.path);
    const exists = fs.existsSync(abs);
    if (exists && body.overwrite !== true) return json(res, 409, { error: "A note already exists at that path." });
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    writeAtomic(abs, body.content);
    invalidate();
    json(res, exists ? 200 : 201, { path: body.path, created: !exists });
  }

  async function handle(req, res, url) {
    const p = url.pathname;
    const m = req.method;
    if (p === "/api/vault" && m === "GET") return json(res, 200, view());
    if (p === "/api/vault" && m === "PUT") return putConfig(req, res);
    if (p === "/api/vault/known" && m === "GET") return json(res, 200, { vaults: known() });
    if (!vaultOk()) return json(res, 409, { error: NO_VAULT });
    if (p === "/api/vault/search" && m === "GET") {
      const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 20));
      return json(res, 200, { results: search(url.searchParams.get("q") ?? "", limit) });
    }
    if (p === "/api/vault/mentions" && m === "GET") return json(res, 200, { notes: mentions(url.searchParams.get("key") ?? "", url.searchParams.get("id") ?? "") });
    if (p === "/api/vault/note" && m === "POST") return writeNote(req, res);
    if (p === "/api/vault/auto-projects" && m === "GET") {
      if (!source) return json(res, 200, { projects: [] });
      const { state, titles, visible, origin } = source();
      return json(res, 200, { projects: syncAutoBoards(state, auto(), {}, { origin, titles, visible, dry: true }).projects });
    }
    if (p === "/api/vault/auto-archive" && m === "GET") {
      const dir = `${auto().folder}/Archive/`;
      const boards = allMarkdown().filter((f) => f.path.startsWith(dir)).map((f) => ({ path: f.path, title: path.basename(f.path, ".md") }));
      return json(res, 200, { boards });
    }
    if (p === "/api/boards/auto/sync" && m === "POST") {
      const body = await readBody(req, res);
      if (!body) return;
      if (!source) return json(res, 503, { error: "Auto boards are not ready yet." });
      return json(res, 200, autoSync({ rebuild: body.rebuild === true, force: true }));
    }
    if (p === "/api/boards" || p.startsWith("/api/boards/")) {
      return boardRoute(req, res, url, { json, readBody, boardsFolder: config.boardsFolder, skipPrefix: `${auto().folder}/Archive/`, resolve, allMarkdown, writeAtomic, invalidate });
    }
    return json(res, 404, { error: "Not found." });
  }

  let source = null;
  /** Writes the auto boards from the current chats. Off or no vault: nothing. `force` runs even when switched off. */
  function autoSync({ rebuild = false, force = false } = {}) {
    const cfg = auto();
    if (!source || !vaultOk() || (!cfg.enabled && !force)) return { boards: [] };
    const { state, titles, visible, origin, pull, runs } = source();
    if (pull && cfg.groupBy === "project") pullBoards(cfg, pull, origin);
    const withRuns = runs ? { ...state, sessions: { ...state.sessions, ...runs } } : state;
    return syncAutoBoards(withRuns, cfg, { resolve, writeAtomic, invalidate, memFile, root: path.resolve(config.path) }, { origin, titles, visible, rebuild });
  }

  // Cards a pull already started, kept while the card is still unlinked on its board, so a failed write never starts it twice.
  const started = new Set();
  /** Starts chats for cards in each project board's Next column. pull: { sessions(), start(project, { prompt, title }) -> id }. */
  function pullBoards(cfg, pull, origin) {
    const live = pull.sessions();
    for (const f of allMarkdown()) {
      const rest = f.path.startsWith(`${cfg.folder}/`) ? f.path.slice(cfg.folder.length + 1) : null;
      if (!rest || rest.includes("/")) continue;
      try {
        const abs = resolve(f.path);
        const buf = fs.readFileSync(abs);
        const board = parseBoard(buf.toString("utf8"));
        if (!/^canopy-auto\s*:/m.test(board.frontmatter ?? "")) continue;
        const project = rest.slice(0, -3);
        const start = (o) => {
          const key = `${f.path}\n${o.prompt}`;
          if (started.has(key)) throw new Error("already started");
          const id = pull.start(project, o);
          started.add(key);
          return id;
        };
        if (pullBoard(board, live, start, origin) && writeAtomic(abs, serializeBoard(board), sha1(buf))) invalidate();
        const waiting = new Set(board.lists.flatMap((l) => l.cards).filter((c) => !chatKeysOf(c.text).length).map((c) => `${f.path}\n${c.text.trim()}`));
        for (const k of started) if (k.startsWith(`${f.path}\n`) && !waiting.has(k)) started.delete(k);
      } catch (e) { console.error(`pull work: ${f.path}:`, e.message); }
    }
  }

  return {
    autoSync,
    /** fn() -> { state, titles, visible(key), origin } */
    setAutoSource(fn) { source = fn; },
    async route(req, res, url) {
      const p = url.pathname;
      if (!(p === "/api/vault" || p.startsWith("/api/vault/") || p === "/api/boards" || p.startsWith("/api/boards/"))) return false;
      if (req.method !== "GET" && crossSite(req)) { json(res, 403, { error: "Cross-site requests are not allowed." }); return true; }
      try {
        await handle(req, res, url);
      } catch (err) {
        if (!res.headersSent) json(res, err.status ?? 500, { error: err.status ? err.message : "The vault request failed." });
      }
      return true;
    },
  };
}
