import fs from "node:fs";
import path from "node:path";
import { writeAtomic } from "../vault.mjs";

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
    if (!fs.existsSync(file)) return empty();
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!raw || typeof raw !== "object") return empty();
    const items = raw.items && typeof raw.items === "object" && !Array.isArray(raw.items) ? raw.items : {};
    const cleanItems = {};
    for (const [k, v] of Object.entries(items)) if (typeof k === "string" && k && typeof v === "number") cleanItems[k] = v;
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
  let state = readState(file);

  const persist = () => save(file, state);

  return {
    get() {
      return { ...state, items: { ...state.items }, hiddenLinearTeams: [...state.hiddenLinearTeams], hiddenLinearProjects: [...state.hiddenLinearProjects] };
    },
    update(body) {
      if (!body || typeof body !== "object") return this.get();
      const seed = entriesOf(body.seed);
      if (seed.length && !state.seeded) {
        state = { ...state, seeded: true, items: { ...state.items } };
        for (const { key, at } of seed) state.items[key] = at;
      }
      const seen = entriesOf(body.seen);
      if (seen.length) {
        state = { ...state, items: { ...state.items } };
        for (const { key, at } of seen) state.items[key] = Math.max(state.items[key] ?? 0, at);
      }
      const teams = dedupeStrings(body.hiddenLinearTeams);
      if (teams) state = { ...state, hiddenLinearTeams: teams };
      const projects = dedupeStrings(body.hiddenLinearProjects);
      if (projects) state = { ...state, hiddenLinearProjects: projects };
      state = { ...state, items: trimItems(state.items) };
      persist();
      return this.get();
    },
  };
}
