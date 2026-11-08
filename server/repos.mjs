import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DAY_MS = 86_400_000;
const CACHE_MS = 2 * 60_000;
const CONCURRENCY = 4;
const HERE = path.dirname(fileURLToPath(import.meta.url));

const cache = new Map();

const git = (args, timeout = 5000) => new Promise((resolve) => {
  execFile("git", args, { timeout, windowsHide: true, maxBuffer: 16 << 20 }, (err, stdout) => resolve(err ? null : stdout));
});

async function mapLimit(items, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
  return out;
}

const sinceDate = (now) => {
  const d = new Date(now - 365 * DAY_MS);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export async function getRepos({ folders = [], now = Date.now() } = {}) {
  const key = [...new Set(folders)].sort().join("\n");
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_MS) return hit.value;

  // Worktrees share one common git dir; count each repo once, under its main checkout.
  const found = await mapLimit([HERE, ...folders].filter((dir) => fs.existsSync(dir)), async (dir) => {
    const [top, common] = ((await git(["-C", dir, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"])) ?? "").trim().split(/\r?\n/);
    if (!top || !common) return null;
    const main = path.basename(common) === ".git" ? path.dirname(common) : top;
    return { key: path.resolve(common).toLowerCase(), top: path.resolve(fs.existsSync(main) ? main : top) };
  });
  const unique = new Map();
  for (const f of found) if (f && !unique.has(f.key)) unique.set(f.key, f.top);

  const since = sinceDate(now);
  let failed = false;
  const repos = await mapLimit([...unique.values()], async (top) => {
    const out = await git(["-C", top, "log", "--all", `--since=${since}`, "--date=short-local", "--format=%ad"], 30_000);
    if (out === null) failed = true;
    const days = {};
    let total = 0;
    for (const line of (out ?? "").split(/\r?\n/)) {
      if (!line) continue;
      days[line] = (days[line] ?? 0) + 1;
      total++;
    }
    return { path: top, name: path.basename(top), days, total };
  });
  repos.sort((a, b) => b.total - a.total);
  const value = { generatedAt: now, repos };
  // A failed git log is kept 15 s, so a broken repo cannot rerun every repo on each request.
  cache.set(key, { at: failed ? now - CACHE_MS + 15_000 : now, value });
  return value;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Commits on one local day in one repo. Only repos from the last getRepos answer are allowed. */
export async function getRepoDay({ path: repo, day }) {
  if (!DAY_RE.test(day ?? "")) return { error: "day must be YYYY-MM-DD", commits: [] };
  const [y, m, d] = day.split("-").map(Number);
  const start = new Date(y, m - 1, d);
  if (start.getFullYear() !== y || start.getMonth() !== m - 1 || start.getDate() !== d) return { error: "no such day", commits: [] };
  const known = [...cache.values()].find((c) => c.value.repos.some((r) => r.path === repo));
  if (!known) return { error: "unknown repo", commits: [] };
  // The graph counts author dates of the commits git log --since gives (a committer-date filter), so read the same set and keep this day's author dates.
  const out = await git(["-C", repo, "log", "--all", `--since=${sinceDate(known.value.generatedAt)}`,
    "--date=format-local:%Y-%m-%d %H:%M", "--format=%h%x09%an%x09%ad%x09%s"], 30_000);
  if (out == null) return { error: "git log failed", commits: [] };
  const commits = [];
  for (const line of out.split(/\r?\n/)) {
    const [hash, author, when = "", ...rest] = line.split("\t");
    if (!hash || !when.startsWith(`${day} `)) continue;
    commits.push({ hash, author, time: when.slice(11), subject: rest.join("\t") });
    if (commits.length === 200) break;
  }
  return { repo, day, commits };
}
