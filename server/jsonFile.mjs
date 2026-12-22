import fs from "node:fs";
import { sha1 } from "./board.mjs";

/** A JSON file's value, or `fallback` when it is missing or unreadable. */
export const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; } };

// With expectVersion, re-hashes the file before every rename attempt and returns false if it changed.
export function writeAtomic(file, text, expectVersion, mode) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text, mode == null ? undefined : { mode });
  return renameRetry(tmp, file, expectVersion == null ? null : () => { try { return sha1(fs.readFileSync(file)) === expectVersion; } catch { return false; } });
}

// Windows refuses to rename over a file another process has open. Wait a little and try again; on failure drop the temp file.
export const RENAME_RETRY = new Set(["EPERM", "EACCES", "EBUSY"]);
function renameRetry(tmp, file, unchanged) {
  for (let i = 0; ; i++) {
    if (unchanged && !unchanged()) { fs.rmSync(tmp, { force: true }); return false; }
    try { fs.renameSync(tmp, file); return true; } catch (err) {
      if (i >= 4 || !RENAME_RETRY.has(err.code)) { fs.rmSync(tmp, { force: true }); throw err; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * 2 ** i);
    }
  }
}
