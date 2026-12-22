import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";

const CACHE_MS = 30_000;
const MAX_FILES = 20_000;
const MAX_FOLDERS = 20;
const WALK_ENTRIES = 50_000;
const WALK_MS = 1500;
const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", "__pycache__", ".venv", "venv", "coverage"]);
// A repo's own config must not run anything while we list it: fsmonitor and the untracked cache can start hooks.
const SAFE_GIT = ["-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false"];

/** Files under cwd: git's tracked and untracked-but-not-ignored list, or a bounded walk outside a repo. */
export function createFileLister({ run = gitFiles, walk = walkFiles, now = Date.now } = {}) {
  const cache = new Map();
  return async function files(cwd) {
    const hit = cache.get(cwd);
    if (hit && now() - hit.at < CACHE_MS) return hit.files;
    // Walk only when git is missing or says the folder is no repo; any other git failure (timeout, ownership) lists nothing,
    // because the walk cannot honour .gitignore and could surface ignored secrets.
    const noRepo = (err) => err?.code === "ENOENT" || /not a git repository/i.test(`${err?.message ?? ""}${err?.stderr ?? ""}`);
    let list = await run(cwd).catch((err) => (noRepo(err) ? null : []));
    if (!list) list = await walk(cwd);
    const entry = { at: now(), files: list.slice(0, MAX_FILES) };
    // Drop expired folders, then the oldest, so the cache holds at most MAX_FOLDERS lists.
    for (const [k, v] of cache) if (now() - v.at >= CACHE_MS) cache.delete(k);
    cache.delete(cwd);
    cache.set(cwd, entry);
    while (cache.size > MAX_FOLDERS) cache.delete(cache.keys().next().value);
    return entry.files;
  };
}

function gitFiles(cwd) {
  return new Promise((resolve, reject) => {
    // -z keeps non-ASCII names as they are instead of quoting them.
    execFile("git", [...SAFE_GIT, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd, timeout: 5000, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
      (err, out, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve(out.split("\0").filter(Boolean))));
  });
}

/** A bounded, asynchronous walk: stops at an entry budget or a time budget so a huge tree never stalls the server. */
async function walkFiles(root) {
  const out = [];
  const stack = [""];
  const until = Date.now() + WALK_MS;
  let seen = 0;
  while (stack.length && out.length < MAX_FILES && seen < WALK_ENTRIES && Date.now() < until) {
    const rel = stack.pop();
    let entries;
    try { entries = await fs.promises.readdir(path.join(root, rel), { withFileTypes: true }); } catch { continue; }
    seen += entries.length;
    for (const e of entries) {
      if (e.name.startsWith(".") && e.name !== ".github") continue;
      const p = rel ? `${rel}/${e.name}` : e.name;
      // Dirent.isDirectory is false for symlinks, so link loops are never followed.
      if (e.isDirectory()) { if (!SKIP.has(e.name)) stack.push(p); }
      else out.push(p);
    }
  }
  return out;
}

/** Rank paths for a query: file name starts with it, then file name contains it, then path contains it, then letters in order. */
export function rankFiles(files, q, limit = 20) {
  const query = String(q ?? "").toLowerCase().replace(/\\/g, "/");
  if (!query) return files.slice(0, limit);
  const scored = [];
  for (const f of files) {
    const lower = f.toLowerCase();
    const base = lower.slice(lower.lastIndexOf("/") + 1);
    const score = base.startsWith(query) ? 4 : base.includes(query) ? 3 : lower.includes(query) ? 2 : subsequence(lower, query) ? 1 : 0;
    if (score) scored.push([score, f.length, f]);
  }
  scored.sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2].localeCompare(b[2]));
  return scored.slice(0, limit).map(s => s[2]);
}

function subsequence(text, q) {
  let i = 0;
  for (const c of text) if (c === q[i] && ++i === q.length) return true;
  return false;
}
