import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { platform } from "./platform.mjs";

const fwd = (p) => p.replace(/\\/g, "/");
// Folder -> { found, at }. Entries expire, so a folder that becomes a repo (git init, a nested .git) is seen without a restart.
const roots = new Map();
const ROOT_TTL = 60_000;
const cached = (d) => { const e = roots.get(d); return e && Date.now() - e.at < ROOT_TTL ? e : null; };

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const trim = (p) => p.replace(/\/+$/, "");

// Absolute paths in shell commands: drive letters and Git Bash /c/ on Windows; home, volume and system roots on macOS and Linux.
// A quoted path may hold spaces; an unquoted one ends at the first space, so "git -C /repo status" gives /repo.
const cmdPaths = (root) => new RegExp(String.raw`(?<![\w.\\/-])(["'])(${root}[^"'\r\n]*)\1|(?<![\w.\\/-])(${root}[^\s"'\`|;&<>]*)`, "g");
const WIN_CMD = cmdPaths(String.raw`(?:[A-Za-z]:[\\/]|\/[a-z]\/)`);
const POSIX_CMD = cmdPaths(String.raw`(?:~|\/(?:Users|home|Volumes|private|opt|tmp|var|srv|mnt))\/`);

/** Folders a tool call touched. `platform` and `home` default to this machine; tests pass others. */
export function pathsFromTool(name, input = {}, { platform = process.platform, home = os.homedir() } = {}) {
  const win = platform === "win32";
  const clean = (raw) => {
    let p = fwd(raw.trim());
    if (win && /^\/[A-Za-z]\//.test(p)) p = `${p[1].toUpperCase()}:${p.slice(2)}`;
    if (p.startsWith("~/")) p = fwd(home) + p.slice(1);
    return p;
  };
  const out = new Set();
  for (const k of ["file_path", "path", "notebook_path"]) {
    const v = input[k];
    if (typeof v !== "string") continue;
    const p = clean(v);
    if (!/^[A-Za-z]:\//.test(p) && !p.startsWith("/")) continue;
    out.add(isDir(p) ? trim(p) : path.posix.dirname(p));
  }
  if ((name === "Bash" || name === "PowerShell") && typeof input.command === "string") {
    const found = [...input.command.matchAll(win ? WIN_CMD : POSIX_CMD)].map((m) => m[2] ?? m[3]);
    for (const raw of found.slice(0, 5)) {
      const p = trim(clean(raw));
      out.add(path.posix.extname(p) ? path.posix.dirname(p) : p);
    }
  }
  return [...out];
}

const fromGitFile = (d, text) => /^gitdir:\s*(.+?)\/\.git\/worktrees\//m.exec(fwd(text))?.[1] ?? d;
const remember = (dir, found, walked) => {
  const at = Date.now();
  roots.set(dir, { found, at });
  for (const d of walked) if (found === null || d.length > found.length) roots.set(d, { found, at });
  return found;
};

export function repoRoot(dir) {
  const hit = cached(dir);
  if (hit) return hit.found;
  let found = null;
  const walked = [];
  for (let d = fwd(dir); ; d = path.posix.dirname(d)) {
    // Ancestors are shared by most chats, so each folder is checked once per ROOT_TTL.
    const c = cached(d);
    if (c) { found = c.found; break; }
    walked.push(d);
    const git = `${d}/.git`;
    try {
      if (fs.statSync(git).isDirectory()) { found = d; break; }
      found = fromGitFile(d, fs.readFileSync(git, "utf8"));
      break;
    } catch {}
    const up = path.posix.dirname(d);
    if (up === d || up === ".") break;
  }
  return remember(dir, found, walked);
}

/** The same walk without blocking the event loop, so later repoRoot calls hit the cache. */
export async function warmRoots(dirs) {
  for (const dir of dirs) {
    if (cached(dir)) continue;
    let found = null;
    const walked = [];
    for (let d = fwd(dir); ; d = path.posix.dirname(d)) {
      const c = cached(d);
      if (c) { found = c.found; break; }
      walked.push(d);
      const git = `${d}/.git`;
      try {
        if ((await fs.promises.stat(git)).isDirectory()) { found = d; break; }
        found = fromGitFile(d, await fs.promises.readFile(git, "utf8"));
        break;
      } catch {}
      const up = path.posix.dirname(d);
      if (up === d || up === ".") break;
    }
    remember(dir, found, walked);
  }
}

export const _resetRoots = () => roots.clear();

const norm = (p) => (platform.win ? trim(fwd(p)).toLowerCase() : trim(fwd(p)));
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return p; } };
let realTmp = null;
const within = (p, d) => { const a = norm(p), b = norm(d); return a === b || a.startsWith(`${b}/`); };

export function contentProject(touch, cwd, names = {}, opts = {}) {
  if (!cwd) return { name: "Unknown", root: null };
  const home = opts.home ?? os.homedir();
  // realpath is a blocking call, so the temp folder's real path is looked up once per temp folder.
  const tmp = os.tmpdir();
  if (realTmp?.[0] !== tmp) realTmp = [tmp, real(tmp)];
  const scratchDirs = opts.scratch ?? [tmp, realTmp[1], path.join(home, "Backups-local")];
  const isScratch = (p) => scratchDirs.some((d) => within(p, d));
  const sums = new Map();
  for (const [dir, n] of Object.entries(touch ?? {})) {
    if (isScratch(dir)) continue;
    // A folder that was renamed or deleted since the chat ran has no repo on disk; fall back to its folder under Documents.
    const r = repoRoot(dir) ?? looseRoot(dir, home)?.root;
    if (r) sums.set(r, (sums.get(r) ?? 0) + n);
  }
  let root = null;
  let best = 0;
  for (const [r, n] of sums) if (n > best) { root = r; best = n; }
  if (!root) {
    if (isScratch(cwd)) return { name: "Scratch", root: null };
    root = repoRoot(cwd);
  }
  if (!root) {
    const loose = looseRoot(cwd, home);
    if (loose?.other) return { name: "Other", root: null };
    root = loose?.root ?? null;
  }
  root ??= fwd(cwd);
  const base = path.posix.basename(root);
  // Worktree folders (<repo>-lanes, <repo>-token) belong to their repo.
  const repo = base.replace(/-(lanes|token)$/i, "");
  return { name: names[base] ?? names[repo] ?? names[repo.toLowerCase()] ?? repo, root };
}

// Under any user's home (old profiles too): home, Documents and Documents/Personal are not projects ({ other: true });
// a loose folder under Documents belongs to its first folder there (Documents/Personal/<x>/... -> x).
function looseRoot(p, home) {
  if (!within(p, path.dirname(home))) return null;
  const parts = fwd(p).split("/");
  const at = norm(path.dirname(home)).split("/").length + 1;
  let top = at + 1;
  const docs = parts[at]?.toLowerCase() === "documents";
  if (docs && parts[top]?.toLowerCase() === "personal") top++;
  if (parts.length <= at || (docs && parts.length <= top)) return { other: true };
  return docs ? { root: parts.slice(0, top + 1).join("/") } : null;
}
