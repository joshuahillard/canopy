import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DAY_MS = 86_400_000;
const CACHE_MS = 10 * 60_000;
const CONCURRENCY = 4;
const HERE = path.dirname(fileURLToPath(import.meta.url));

const cache = new Map();

const git = (args) => new Promise((resolve) => {
  execFile("git", args, { timeout: 5000, windowsHide: true, maxBuffer: 16 << 20 }, (err, stdout) => resolve(err ? null : stdout));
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

  const tops = await mapLimit([HERE, ...folders].filter((dir) => fs.existsSync(dir)),
    async (dir) => (await git(["-C", dir, "rev-parse", "--show-toplevel"]))?.trim() || null);
  const unique = new Map();
  for (const top of tops) if (top) unique.set(path.resolve(top).toLowerCase(), path.resolve(top));

  const since = sinceDate(now);
  const repos = await mapLimit([...unique.values()], async (top) => {
    const out = await git(["-C", top, "log", "--all", `--since=${since}`, "--date=short-local", "--format=%ad"]);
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
