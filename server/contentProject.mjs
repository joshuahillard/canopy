import fs from "node:fs";
import path from "node:path";

const fwd = (p) => p.replace(/\\/g, "/");
const roots = new Map();

const toWin = (p) => (/^\/[A-Za-z]\//.test(p) ? `${p[1].toUpperCase()}:${p.slice(2)}` : p);
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const trim = (p) => p.replace(/\/+$/, "");

export function pathsFromTool(name, input = {}) {
  const out = new Set();
  for (const k of ["file_path", "path", "notebook_path"]) {
    const v = input[k];
    if (typeof v !== "string") continue;
    const p = toWin(fwd(v));
    if (!/^[A-Za-z]:\//.test(p) && !p.startsWith("/")) continue;
    out.add(isDir(p) ? trim(p) : path.posix.dirname(p));
  }
  if ((name === "Bash" || name === "PowerShell") && typeof input.command === "string") {
    const found = input.command.match(/(?:[A-Za-z]:[\\/]|\/[a-z]\/)[^"'`|;&<>\r\n]*/g) ?? [];
    for (const raw of found.slice(0, 5)) {
      const p = trim(toWin(fwd(raw.trim())));
      out.add(path.posix.extname(p) ? path.posix.dirname(p) : p);
    }
  }
  return [...out];
}

export function repoRoot(dir) {
  if (roots.has(dir)) return roots.get(dir);
  let found = null;
  for (let d = fwd(dir); ; d = path.posix.dirname(d)) {
    const git = `${d}/.git`;
    try {
      if (fs.statSync(git).isDirectory()) { found = d; break; }
      const m = /^gitdir:\s*(.+?)\/\.git\/worktrees\//m.exec(fwd(fs.readFileSync(git, "utf8")));
      found = m ? m[1] : d;
      break;
    } catch {}
    const up = path.posix.dirname(d);
    if (up === d || up === ".") break;
  }
  roots.set(dir, found);
  return found;
}

export const _resetRoots = () => roots.clear();

export function contentProject(touch, cwd, names = {}) {
  if (!cwd) return { name: "Unknown", root: null };
  const sums = new Map();
  for (const [dir, n] of Object.entries(touch ?? {})) {
    const r = repoRoot(dir);
    if (r) sums.set(r, (sums.get(r) ?? 0) + n);
  }
  let root = null;
  let best = 0;
  for (const [r, n] of sums) if (n > best) { root = r; best = n; }
  root ??= repoRoot(cwd) ?? fwd(cwd);
  const base = path.posix.basename(root);
  return { name: names[base] ?? base, root };
}
