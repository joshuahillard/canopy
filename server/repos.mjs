import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DAY_MS = 86_400_000;
const CACHE_MS = 10 * 60_000;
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
  const repos = await mapLimit([...unique.values()], async (top) => {
    const out = await git(["-C", top, "log", "--all", `--since=${since}`, "--date=short-local", "--format=%ad"], 30_000);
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
  cache.set(key, { at: now, value });
  return value;
}
