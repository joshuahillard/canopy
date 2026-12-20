// Foreman customers workspaces: ~/.foreman/workspaces.json lists roots whose direct subfolders holding task.md are customer accounts. Read-only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const read = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return ""; } };
const DONE = /^(done|closed|solved|complete|completed)\b/i;
const TEXT_EXT = new Set([".md", ".csv", ".txt", ".json"]);
const MAX_TEXT = 200 * 1024;
const MAX_FILES = 200;

function roots(env) {
  try {
    const reg = JSON.parse(fs.readFileSync(path.join(env.FOREMAN_HOME || path.join(os.homedir(), ".foreman"), "workspaces.json"), "utf8"));
    return (Array.isArray(reg?.workspaces) ? reg.workspaces : []).map((w) => (typeof w?.root === "string" ? real(w.root) : null)).filter(Boolean);
  } catch { return []; }
}

/** Markdown lines outside code fences and HTML comments, as [text, 1-based line]. */
function proseLines(text) {
  const out = [];
  let fence = false, comment = false;
  text.split("\n").forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; return; }
    if (fence) return;
    if (comment) { if (line.includes("-->")) comment = false; return; }
    if (line.includes("<!--") && !line.includes("-->")) { comment = true; return; }
    out.push([line.replace(/<!--.*?-->/g, ""), i + 1]);
  });
  return out;
}

function parseTask(text) {
  const lines = proseLines(text);
  const sections = [], work = [];
  let item = null, inNext = false;
  for (const [line, n] of lines) {
    const h = /^(#{1,2})\s+(.+?)\s*$/.exec(line);
    if (h) {
      sections.push({ heading: h[2], line: n });
      item = null; inNext = false;
      const w = h[1] === "##" && /^([^\s:]+):(\S+)$/.exec(h[2]);
      if (w && !/[<>]/.test(w[2])) { item = { id: h[2], title: w[2], status: "", tracker: null, nextAction: "" }; work.push(item); }
      continue;
    }
    if (!item) continue;
    const s = /^\*\*Status:\*\*\s*(.*)$/.exec(line);
    const t = /^\*\*Tracker:\*\*\s*(.*)$/.exec(line);
    if (s) item.status = s[1].trim();
    else if (t) item.tracker = /^none$/i.test(t[1].trim()) || !t[1].trim() ? null : t[1].trim();
    else if (/^###\s+Next action/i.test(line)) inNext = true;
    else if (/^#{3,}\s/.test(line)) inNext = false;
    else if (inNext && !item.nextAction && line.trim()) item.nextAction = line.trim().replace(/^[-*]\s+/, "");
  }
  const links = [], seen = new Set();
  for (const [line] of lines) for (const m of line.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)) if (!seen.has(m[2])) { seen.add(m[2]); links.push({ label: m[1], url: m[2] }); }
  return { work, sections, links };
}

const counts = (work) => ({
  open: work.filter((w) => !DONE.test(w.status)).length,
  blocked: work.filter((w) => /block|waiting/i.test(w.status)).length,
});

function summary(folder) {
  const parsed = parseTask(read(path.join(folder, "task.md")));
  let updated = null;
  try { updated = fs.statSync(path.join(folder, "task.md")).mtime.toISOString(); } catch {}
  return { parsed, row: { key: path.basename(folder), folder, ...counts(parsed.work), updated } };
}

/** {workspace:false}, or {workspace:true, root, accounts:[{key, folder, open, blocked, updated}]} when `folder` is a registered root. Accounts are sorted A to Z. */
export function foremanAccounts(folder, env = process.env) {
  const target = typeof folder === "string" && folder ? real(folder) : null;
  if (!target || !roots(env).includes(target)) return { workspace: false };
  const accounts = fs.readdirSync(target, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && fs.existsSync(path.join(target, e.name, "task.md")))
    .map((e) => summary(path.join(target, e.name)).row)
    .sort((a, b) => a.key.localeCompare(b.key));
  return { workspace: true, root: target, accounts };
}

/** The account folder's real path when it is a direct child of a registered root holding task.md, else null. */
export function accountFolder(folder, env = process.env) {
  const f = typeof folder === "string" && folder ? real(folder) : null;
  if (!f || !roots(env).includes(path.dirname(f)) || path.basename(f).startsWith(".")) return null;
  return fs.existsSync(path.join(f, "task.md")) ? f : null;
}

function listFiles(dir, rel = "", depth = 0, out = []) {
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.isSymbolicLink() || out.length >= MAX_FILES) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) { if (depth < 3) listFiles(dir, r, depth + 1, out); }
    else if (e.isFile()) out.push({ path: r, size: fs.statSync(path.join(dir, r)).size });
  }
  return out;
}

/** Full read-only context for one account, or null when it is not an account. */
export function foremanAccount(folder, env = process.env) {
  const f = accountFolder(folder, env);
  if (!f) return null;
  const { parsed, row } = summary(f);
  const files = listFiles(f).sort((a, b) => a.path.localeCompare(b.path));
  const block = /```json\s+foreman-tests\s*\n([\s\S]*?)```/.exec(read(path.join(f, "tests.md")));
  let suites = [];
  try {
    const raw = block ? JSON.parse(block[1]).suites : [];
    suites = (Array.isArray(raw) ? raw : []).map((s) => ({ name: String(typeof s === "string" ? s : s?.name ?? s?.id ?? "") })).filter((s) => s.name);
  } catch {}
  const receipts = files.filter((x) => x.path.startsWith("evidence/"))
    .map((x) => ({ path: x.path, mtime: fs.statSync(path.join(f, x.path)).mtime.toISOString() }));
  return {
    ...row, work: parsed.work, sections: parsed.sections,
    tests: { suites, receipts, sheet: files.some((x) => x.path === "test-sheet.csv") },
    files, links: parsed.links,
  };
}

/** {path, text, truncated} for a text file inside an account folder, or null. Rejects `..`, absolute paths, dotfiles and symlinks. */
export function foremanFile(folder, rel, env = process.env) {
  const f = accountFolder(folder, env);
  if (!f || typeof rel !== "string" || !rel || path.isAbsolute(rel) || rel.includes("\\") || rel.includes("\0")) return null;
  const parts = rel.split("/");
  if (parts.some((p) => !p || p === "." || p === ".." || p.startsWith("."))) return null;
  if (!TEXT_EXT.has(path.extname(rel).toLowerCase())) return null;
  let cur = f;
  try {
    for (const p of parts) { cur = path.join(cur, p); if (fs.lstatSync(cur).isSymbolicLink()) return null; }
    if (!fs.statSync(cur).isFile()) return null;
    const fd = fs.openSync(cur, "r");
    try {
      const buf = Buffer.alloc(MAX_TEXT + 1);
      const n = fs.readSync(fd, buf, 0, MAX_TEXT + 1, 0);
      return { path: rel, text: buf.subarray(0, Math.min(n, MAX_TEXT)).toString("utf8"), truncated: n > MAX_TEXT };
    } finally { fs.closeSync(fd); }
  } catch { return null; }
}
