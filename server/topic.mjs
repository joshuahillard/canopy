import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { repoRoot, contentProject } from "./contentProject.mjs";
import { platform } from "./platform.mjs";

const fwd = (p) => String(p).replace(/\\/g, "/");
const trim = (p) => fwd(p).replace(/\/+$/, "");
const norm = (p) => (platform.win ? trim(p).toLowerCase() : trim(p));
const within = (p, d) => { const a = norm(p), b = norm(d); return a === b || a.startsWith(`${b}/`); };
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return p; } };

const MODES = new Set(["default", "plan", "acceptedits", "auto", "bypasspermissions"]);
// The whole message is a greeting or probe, not a real ask that starts with one.
const TRIVIAL_ASK = /^\s*(ping|hi|hello|hey|test)[\s!.?,]*$/i;
const TRIVIAL_TITLE = /\b(ping|greeting|test chat|reply test)\b/i;

function scratchPath(p, scratchDirs) {
  if (scratchDirs.some((d) => within(p, d))) return true;
  return fwd(p).split("/").some((seg) => /(^|[-_.])scratch([-_.]|$)/i.test(seg) || seg.toLowerCase() === "probe");
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const countWord = (text, w) => text.match(new RegExp(`(?<![\\w])${escapeRe(w)}(?![\\w])`, "gi"))?.length ?? 0;

function matchKnown(text, known) {
  let best = null;
  let bestN = 0;
  for (const k of known) {
    let n = 0;
    for (const w of k.words) n += countWord(text, w);
    if (n > bestN) { best = k; bestN = n; }
  }
  return best;
}

/** The topic project whose keywords appear most often as whole words in the text; `word` is its first matching keyword. */
function matchTopic(text, known) {
  let best = null;
  for (const k of known) {
    let n = 0;
    let word = null;
    for (const w of k.keywords ?? []) {
      const c = countWord(text, w);
      if (c) { n += c; word ??= w; }
    }
    if (n > (best?.n ?? 0)) best = { name: k.name, word, n };
  }
  return best;
}

/** Decides which project a chat is about. Pure apart from reading repo roots from disk. */
export function detectProject(s, ctx = {}) {
  const home = ctx.home ?? os.homedir();
  const scratchDirs = ctx.scratch ?? [os.tmpdir(), real(os.tmpdir()), path.join(home, "Backups-local")];
  const names = ctx.names ?? {};
  const known = ctx.known ?? [];
  const cached = ctx.cached?.(s.key, s.title ?? "", s.ask ?? "") ?? null;
  const feature = cached?.feature || null;
  const opts = { home, scratch: scratchDirs };
  // A bare folder outside any repo and outside Documents (for example C:/VMs/iso) is not a project.
  const resolve = (dir) => {
    const r = contentProject({}, dir, names, opts);
    return r.root && (repoRoot(dir) || within(dir, path.join(home, "Documents"))) ? r : { name: "Other", root: null };
  };
  const labeled = (name, root) => (root && known.find((k) => k.root && norm(k.root) === norm(root))?.name) || name;
  const out = (name, root, why, drop = false) => ({ name: labeled(name, root), root: root ?? null, why, drop, feature });

  // 1 override
  const ov = ctx.overrides?.[s.key];
  if (ov?.name) return { name: ov.name, root: ov.root ?? null, why: "moved by you", drop: false, feature };

  // 1b topic projects: the chat's title, first ask or topic text names one of their keywords
  const topic = matchTopic(`${s.title ?? ""}\n${(s.ask ?? "").trim().slice(0, 300)}\n${feature ?? ""}`, known);
  if (topic) return { name: topic.name, root: null, why: `about ${topic.word}`, drop: false, feature };

  // 2 drop
  const cwd = s.cwd ? fwd(s.cwd) : "";
  const touches = Object.entries(s.touch ?? {});
  const total = touches.reduce((a, [, n]) => a + n, 0);
  const scratchTouches = touches.reduce((a, [d, n]) => a + (scratchPath(d, scratchDirs) ? n : 0), 0);
  // A chat that tests in a temp folder but edits a real repo belongs to that repo.
  const inScratch = (cwd && scratchPath(cwd, scratchDirs)) || (total > 0 && scratchTouches === total);
  const mode = MODES.has(path.posix.basename(trim(cwd)).toLowerCase());
  const ask = (s.ask ?? "").trim();
  const title = (s.title ?? "").trim();
  if (inScratch || mode || (total === 0 && (TRIVIAL_ASK.test(ask) || TRIVIAL_TITLE.test(title))) || (!ask && !title && total === 0 && (s.iterations ?? 0) <= 1)) {
    return out(inScratch ? "Scratch" : "Unsorted", null, "test or trivial chat", true);
  }

  // 3 touch vote over repo roots
  const vaultRoot = ctx.vaultRoot ? trim(ctx.vaultRoot) : null;
  const vaultName = vaultRoot ? (names[path.posix.basename(vaultRoot)] ?? path.posix.basename(vaultRoot)) : null;
  // Any Obsidian vault counts, not only the one linked in Settings: chats often run from a vault folder.
  const isVault = (root) => !!root && ((vaultRoot && within(root, vaultRoot)) || fs.existsSync(`${root}/.obsidian`));
  const sums = new Map();
  for (const [dir, n] of touches) {
    if (scratchPath(dir, scratchDirs)) continue;
    const r = resolve(dir);
    if (r.root) {
      const e = sums.get(r.root) ?? { name: r.name, n: 0 };
      e.n += n;
      sums.set(r.root, e);
    }
  }
  let vote = null;
  for (const [root, e] of sums) if (!vote || e.n > vote.n) vote = { root, ...e };
  if (vote && vaultRoot && within(vote.root, vaultRoot)) vote = { ...vote, root: vaultRoot, name: vaultName };

  const cwdRes = cwd ? resolve(cwd) : { name: "Other", root: null };
  const cwdOut = vaultRoot && cwd && within(cwd, vaultRoot)
    ? { name: vaultName, root: vaultRoot, vault: true }
    : isVault(cwdRes.root) ? { name: cwdRes.name, root: cwdRes.root, vault: true }
    : { name: cwdRes.root ? cwdRes.name : "Other", root: cwdRes.root, vault: false };

  const weak = (c) => !c || c.name === "Other" || isVault(c.root);
  if (vote && !weak(vote)) return out(vote.name, vote.root, `edits in ${labeled(vote.name, vote.root)} repo`);

  // 4 keyword match when the evidence is the vault, Other or nothing
  const candidate = vote ?? cwdOut;
  if (weak(candidate)) {
    const text = `${s.title ?? ""}\n${ask.slice(0, 500)}`;
    const hit = matchKnown(text, known);
    if (hit) return out(hit.name, hit.root, `title mentions ${hit.name}`);
  }

  // 5 cwd repo; a vault subfolder is the vault
  if (!vote && !weak(cwdOut)) return out(cwdOut.name, cwdOut.root, `ran in ${path.posix.basename(cwdOut.root)} folder`);

  // 6 model answer, only for the vault or Other
  if (cached?.drop) return out("Unsorted", null, "test or trivial chat", true);
  if (cached?.project && cached.project !== "Other") {
    const k = known.find((x) => x.name.toLowerCase() === cached.project.toLowerCase());
    return out(k?.name ?? cached.project, k?.root, `model: ${k?.name ?? cached.project}`);
  }
  const base = vote ?? cwdOut;
  if (!base.root || base.name === "Other") return out("Unsorted", null, "no clear project");
  return out(base.name, base.root, `${vote ? "edits in" : "ran in"} ${labeled(base.name, base.root)} ${vote ? "repo" : "folder"}`);
}

function frontmatter(text) {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const out = { aliases: [] };
  let inAliases = false;
  for (const line of m[1].split(/\r?\n/)) {
    const t = /^title:\s*(.+)$/.exec(line);
    const a = /^aliases:\s*(.*)$/.exec(line);
    if (t) { out.title = t[1].trim().replace(/^["']|["']$/g, ""); inAliases = false; }
    else if (a) {
      inAliases = true;
      const inline = a[1].trim();
      if (inline.startsWith("[")) { out.aliases.push(...inline.slice(1, -1).split(",").map((x) => x.trim().replace(/^["']|["']$/g, "")).filter(Boolean)); inAliases = false; }
      else if (inline) { out.aliases.push(inline.replace(/^["']|["']$/g, "")); inAliases = false; }
    } else if (inAliases) {
      const item = /^\s*-\s*(.+)$/.exec(line);
      if (item) out.aliases.push(item[1].trim().replace(/^["']|["']$/g, "")); else inAliases = false;
    }
  }
  return out;
}

let memo = null;

/** Projects a chat can be about: sidebar projects plus vault hub notes and project memory notes. Cached for 60 s. */
export function knownProjects({ projects = [], vaultRoot = null, names = {}, now = Date.now(), home, scratch } = {}) {
  const sig = JSON.stringify([projects.map((p) => [p.name, p.folder, p.host, p.topic?.keywords]), vaultRoot]);
  if (memo && memo.sig === sig && now - memo.at < 60_000) return memo.value;
  const byName = new Map();
  const add = (name, root, words) => {
    if (!name) return;
    const id = name.toLowerCase();
    const e = byName.get(id) ?? { name, root: null, words: new Set() };
    if (root && !e.root) e.root = root;
    for (const w of [name, ...words]) if (w && w.length >= 3) e.words.add(w);
    byName.set(id, e);
  };
  for (const p of projects) {
    if (p.topic?.keywords?.length) {
      add(p.name, null, []);
      byName.get(p.name.toLowerCase()).keywords = p.topic.keywords;
    }
    if (!p.folder) { add(p.name, null, []); continue; }
    const folder = fwd(p.folder);
    const root = repoRoot(folder) ?? folder;
    const auto = p.host && p.name?.toLowerCase() === String(p.host).toLowerCase();
    const shown = auto ? contentProject({}, folder, names, { home, scratch }).name : p.name;
    add(shown, root, [p.name, path.posix.basename(root), path.posix.basename(folder)]);
  }
  // Repos under Documents/Personal; worktree and token folders belong to their repo.
  const personal = path.join(home ?? os.homedir(), "Documents", "Personal");
  try {
    for (const f of fs.readdirSync(personal, { withFileTypes: true })) {
      if (!f.isDirectory() || /-(lanes|token)$|scratch|backup/i.test(f.name) || !fs.existsSync(path.join(personal, f.name, ".git"))) continue;
      const root = fwd(path.join(personal, f.name));
      add(names[f.name] ?? f.name, root, [f.name.replace(/[-_]/g, " ")]);
    }
  } catch {}
  if (vaultRoot) {
    // Hub notes and hub topic folders (10 Hub/<area>/<topic>/); a trailing number is optional ("AION 2" also matches "AION").
    try {
      for (const f of fs.readdirSync(path.join(vaultRoot, "10 Hub"), { withFileTypes: true })) {
        if (f.isFile() && f.name.endsWith(".md")) add(f.name.slice(0, -3), null, []);
        if (!f.isDirectory()) continue;
        for (const t of fs.readdirSync(path.join(vaultRoot, "10 Hub", f.name), { withFileTypes: true })) {
          if (t.isDirectory()) add(t.name, null, [t.name.replace(/\s+\d+$/, "")]);
        }
      }
    } catch {}
    try {
      const dir = path.join(vaultRoot, "_System", "Memory");
      for (const f of fs.readdirSync(dir)) {
        if (!/^project_.*\.md$/.test(f)) continue;
        const fm = frontmatter(fs.readFileSync(path.join(dir, f), "utf8"));
        if (fm.title) add(fm.title, null, fm.aliases ?? []);
      }
    } catch {}
  }
  const value = [...byName.values()].map((e) => ({ name: e.name, root: e.root, words: [...e.words], ...(e.keywords && { keywords: e.keywords }) }));
  memo = { sig, at: now, value };
  return value;
}

/** Per-chat project overrides stored in one JSON file. */
export function createOverrides({ file, writeAtomic }) {
  let map = null;
  let version = 0;
  let bad = false;
  const get = () => {
    if (map) return map;
    try { map = JSON.parse(fs.readFileSync(file, "utf8")); bad = false; } catch (err) {
      // Only a missing file is empty. Any other failure leaves the file alone and is retried on the next call.
      bad = err.code !== "ENOENT";
      if (!bad) map = {};
      return {};
    }
    return map;
  };
  const set = ({ key, name, root } = {}) => {
    if (typeof key !== "string" || !key) throw Object.assign(new Error("key must be a string."), { status: 400 });
    if (name != null && (typeof name !== "string" || !name.trim())) throw Object.assign(new Error("name must be a string or null."), { status: 400 });
    if (root != null && typeof root !== "string") throw Object.assign(new Error("root must be a string or null."), { status: 400 });
    const next = { ...get() };
    if (bad) throw Object.assign(new Error("The project overrides file is unreadable and must be fixed before chats can be moved."), { status: 409 });
    if (name == null) delete next[key]; else next[key] = { name: name.trim(), root: root ?? null };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeAtomic(file, JSON.stringify(next, null, 2) + "\n");
    map = next;
    version++;
  };
  return { get, set, version: () => version };
}

export const _resetKnown = () => { memo = null; };
