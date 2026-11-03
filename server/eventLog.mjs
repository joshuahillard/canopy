import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

export const dayFile = (dir, d = new Date()) => path.join(dir, d.toISOString().slice(0, 10) + ".jsonl");
export const clipJson = (v, max) => {
  const t = typeof v === "string" ? v : JSON.stringify(v);
  if (t.length <= max) return v;
  return { _truncated: true, text: t.slice(0, max) };
};

export const parseLine = (l) => { try { return [JSON.parse(l)]; } catch { return []; } };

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
