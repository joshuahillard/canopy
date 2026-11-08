import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

export const dayFile = (dir, d = new Date()) => path.join(dir, d.toISOString().slice(0, 10) + ".jsonl");
const clipDeep = (v, cap) => typeof v === "string" ? v.slice(0, cap)
  : Array.isArray(v) ? v.map((x) => clipDeep(x, cap))
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clipDeep(x, cap)]))
  : v;

// An object keeps its keys (file_path, subagent_type, description) and only its long strings are cut.
export const clipJson = (v, max) => {
  const t = typeof v === "string" ? v : JSON.stringify(v);
  if (t === undefined || t.length <= max) return v;
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (let cap = max; cap >= 64; cap >>= 1) {
      const c = clipDeep(v, cap);
      if (JSON.stringify(c).length < max) return { ...c, _truncated: true };
    }
  }
  return { _truncated: true, text: t.slice(0, max) };
};

// A crash mid-append leaves a line with no newline; end it before appending, so the next record stays readable.
export async function endLine(file) {
  const last = Buffer.alloc(1);
  try {
    const fh = await fs.promises.open(file, "r");
    try {
      const { size } = await fh.stat();
      if (!size) return;
      await fh.read(last, 0, 1, size - 1);
    } finally { await fh.close(); }
  } catch { return; }
  if (last[0] !== 0x0a) await fs.promises.appendFile(file, "\n");
}

export const parseLine = (l) => {
  try { const v = JSON.parse(l); return v && typeof v === "object" && !Array.isArray(v) ? [v] : []; } catch { return []; }
};

export function readLinesSync(file) {
  try { return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).flatMap(parseLine); } catch { return []; }
}

export async function readLines(file) {
  const out = [];
  try {
    const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
    for await (const l of rl) if (l) out.push(...parseLine(l));
  } catch {}
  return out;
}

// Strings in a hook body can be megabytes; clip every top-level string field.
export const clipStrings = (ev, max = 8000) => {
  for (const k of Object.keys(ev)) if (typeof ev[k] === "string" && ev[k].length > max) ev[k] = ev[k].slice(0, max);
};

// Events accepted while a rebuild or index build ran may also be on disk already; return only the ones not read.
export const unseen = (base, late) => {
  if (!late.length) return late;
  const seen = new Set(base.filter((e) => e.ts >= late[0].ts).map((e) => JSON.stringify(e)));
  return late.filter((e) => !seen.has(JSON.stringify(e)));
};
