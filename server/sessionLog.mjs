import fs from "node:fs";
import path from "node:path";
import { writeAtomic } from "./jsonFile.mjs";

const metaPath = (dir, id) => path.join(dir, `${id}.json`);
const logPath = (dir, id) => path.join(dir, `${id}.jsonl`);

export function save(dir, s) {
  if (s.removed) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
    writeAtomic(metaPath(dir, s.meta.id), JSON.stringify({ ...s.meta, queue: s.queue }, null, 2));
  } catch (err) {
    console.error(`canopy: could not save session ${s.meta.id}: ${err.message}`);
  }
}

export function readLog(dir, id) {
  const log = [];
  let text = "";
  try { text = fs.readFileSync(logPath(dir, id), "utf8"); } catch { /* no transcript yet */ }
  for (const line of text.split("\n")) {
    if (!line) continue;
    try { log.push(JSON.parse(line)); } catch { /* skip torn line */ }
  }
  return { log, text };
}

export function loadLog(dir, s) {
  if (s.log) return s.log;
  const { log, text } = readLog(dir, s.meta.id);
  s.log = log;
  // A crash mid-write leaves a line with no newline; end it so the next event starts its own line.
  try { if (text && !text.endsWith("\n")) fs.appendFileSync(logPath(dir, s.meta.id), "\n"); } catch { /* read-only disk */ }
  s.seq = s.log.length ? s.log[s.log.length - 1].seq : 0;
  return s.log;
}

export { metaPath, logPath };
