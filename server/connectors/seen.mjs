import fs from "node:fs";
import path from "node:path";
import { writeAtomic } from "../jsonFile.mjs";

const MAX_ITEMS = 5000;

const empty = () => ({ seeded: false, items: {}, hiddenLinearTeams: [], hiddenLinearProjects: [] });

const parseAt = (v) => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") { const t = Date.parse(v); return Number.isFinite(t) ? t : 0; }
  return 0;
};

const dedupeStrings = (arr) => {
  if (!Array.isArray(arr)) return null;
  const out = [];
  const seen = new Set();
  for (const x of arr) {
    if (typeof x !== "string" || !x) continue;
    if (seen.has(x)) continue;
    seen.add(x);
    out.push(x);
  }
  return out;
};

const entriesOf = (block) => {
  if (!block) return [];
  if (Array.isArray(block)) return block.filter((e) => e && typeof e.key === "string" && e.key).map((e) => ({ key: e.key, at: parseAt(e.updatedAt) }));
  if (typeof block === "object") return Object.entries(block).filter(([k]) => typeof k === "string" && k).map(([key, updatedAt]) => ({ key, at: parseAt(updatedAt) }));
  return [];
};

const trimItems = (items) => {
  const keys = Object.keys(items);
  if (keys.length <= MAX_ITEMS) return items;
  const drop = keys.sort((a, b) => items[a] - items[b]).slice(0, keys.length - MAX_ITEMS);
  const next = { ...items };
  for (const k of drop) delete next[k];
  return next;
};

const readState = (file) => {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!raw || typeof raw !== "object") return empty();
    const items = raw.items && typeof raw.items === "object" && !Array.isArray(raw.items) ? raw.items : {};
    const cleanItems = {};
    for (const [k, v] of Object.entries(items)) if (k && typeof v === "number") cleanItems[k] = v;
    return {
      seeded: raw.seeded === true,
      items: cleanItems,
      hiddenLinearTeams: dedupeStrings(raw.hiddenLinearTeams) ?? [],
      hiddenLinearProjects: dedupeStrings(raw.hiddenLinearProjects) ?? [],
    };
  } catch {
    return empty();
  }
};

const save = (file, state) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeAtomic(file, JSON.stringify(state));
};

export function createSeenStore({ file }) {
  // Read the file on every call and build the next state before saving, so a failed write leaves nothing half-applied.
  const get = () => readState(file);
  const update = (body) => {
    let { seeded, items, hiddenLinearTeams, hiddenLinearProjects } = get();
    if (!body || typeof body !== "object") return { seeded, items, hiddenLinearTeams, hiddenLinearProjects };
    const seed = entriesOf(body.seed);
    if (seed.length && !seeded) {
      seeded = true;
      for (const { key, at } of seed) items[key] = at;
    }
    for (const { key, at } of entriesOf(body.seen)) items[key] = Math.max(items[key] ?? 0, at);
    hiddenLinearTeams = dedupeStrings(body.hiddenLinearTeams) ?? hiddenLinearTeams;
    hiddenLinearProjects = dedupeStrings(body.hiddenLinearProjects) ?? hiddenLinearProjects;
    const next = { seeded, items: trimItems(items), hiddenLinearTeams, hiddenLinearProjects };
    save(file, next);
    return next;
  };
  return { get, update };
}
