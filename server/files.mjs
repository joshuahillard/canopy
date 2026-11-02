import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";

const CACHE_MS = 30_000;
const MAX_FILES = 20_000;
const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", "__pycache__", ".venv", "venv", "coverage"]);

/** Files under cwd: git's tracked and untracked-but-not-ignored list, or a bounded walk outside a repo. */
export function createFileLister({ run = gitFiles, walk = walkFiles, now = Date.now } = {}) {
  const cache = new Map();
  return async function files(cwd) {
    const hit = cache.get(cwd);
    if (hit && now() - hit.at < CACHE_MS) return hit.files;
    let list = await run(cwd).catch(() => null);
    if (!list) list = walk(cwd);
    const entry = { at: now(), files: list.slice(0, MAX_FILES) };
    cache.set(cwd, entry);
    return entry.files;
  };
}

function gitFiles(cwd) {
  return new Promise((resolve, reject) => {
    execFile("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd, timeout: 5000, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
      (err, out) => (err ? reject(err) : resolve(out.split("\n").map(s => s.trim()).filter(Boolean))));
  });
}

function walkFiles(root) {
  const out = [];
  const stack = [""];
  while (stack.length && out.length < MAX_FILES) {
    const rel = stack.pop();
    let entries;
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.name.startsWith(".") && e.name !== ".github") continue;
      const p = rel ? `${rel}/${e.name}` : e.name;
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
    let score = base.startsWith(query) ? 4 : base.includes(query) ? 3 : lower.includes(query) ? 2 : subsequence(lower, query) ? 1 : 0;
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
