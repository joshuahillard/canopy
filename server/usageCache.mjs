import fs from "node:fs";
import path from "node:path";
import { RENAME_RETRY } from "./jsonFile.mjs";

export const CACHE_VERSION = 8;

export function loadCache(cachePath) {
  try {
    const raw = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    // An older version keeps its rollups: files still on disk are read again from the start
    // (size -1 and no head never match), and deleted transcripts keep the history they had.
    const stale = raw.version !== CACHE_VERSION;
    return new Map(Object.entries(raw.files ?? {}).map(([p, f]) => [p, { ...f, minutes: new Set(f.minutes), ...(stale ? { size: -1, head: null } : {}) }]));
  } catch {
    return new Map();
  }
}

export async function writeCache(cachePath, files) {
  try { await writeCacheFile(cachePath, files); return true; } catch { return false; /* disk full or locked; the next scan retries */ }
}

// Async so the 3.5 MB write never holds the event loop. Sets become arrays up front: a JSON.stringify replacer is far slower.
async function writeCacheFile(cachePath, files) {
  await fs.promises.mkdir(path.dirname(cachePath), { recursive: true });
  const tmp = `${cachePath}.${process.pid}.tmp`;
  const plain = {};
  for (const [p, f] of files) plain[p] = { ...f, minutes: [...f.minutes] };
  await fs.promises.writeFile(tmp, JSON.stringify({ version: CACHE_VERSION, files: plain }));
  for (let i = 0; ; i++) {
    try { return await fs.promises.rename(tmp, cachePath); } catch (err) {
      if (i >= 4 || !RENAME_RETRY.has(err.code)) { await fs.promises.rm(tmp, { force: true }); throw err; }
      await new Promise((r) => setTimeout(r, 20 * 2 ** i));
    }
  }
}
