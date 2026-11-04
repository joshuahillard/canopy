// Inbox seen state, kept on the server so every device that uses it agrees. Ported from MonoCode inboxSeen.ts.
import fs from "node:fs";
import path from "node:path";
import { writeAtomic } from "../vault.mjs";
import { blockedRepo } from "./github/index.mjs";

const blockedKey = (k) => k.startsWith("github:") && blockedRepo(k.slice(7));

const MAX_ITEMS = 5000;
const ms = (v) => { const t = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(t) ? t : 0; };
const strings = (v) => (Array.isArray(v) ? [...new Set(v.filter((s) => typeof s === "string" && s))] : []);

export function createSeenStore({ file }) {
  const get = () => {
    let s = {};
    try { s = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* missing or unreadable: start empty */ }
    const raw = s.items && typeof s.items === "object" && !Array.isArray(s.items) ? s.items : {};
    // Keys are github:<url>; blocked owners' keys are dropped on read and so on the next write.
    const items = Object.fromEntries(Object.entries(raw).filter(([k]) => !blockedKey(k)));
    return { seeded: s.seeded === true, items, hiddenLinearTeams: strings(s.hiddenLinearTeams), hiddenLinearProjects: strings(s.hiddenLinearProjects) };
  };

  const update = (body = {}) => {
    const s = get();
    // The web client sends { key: updatedAtMs }; [{ key, updatedAt }] also works.
    const entries = (list) => (Array.isArray(list) ? list : list && typeof list === "object" ? Object.entries(list).map(([key, updatedAt]) => ({ key, updatedAt })) : [])
      .filter((e) => e && typeof e.key === "string" && e.key && !blockedKey(e.key));
    const seed = entries(body.seed);
    if (!s.seeded && seed.length) {
      s.seeded = true;
      for (const e of seed) s.items[e.key] = ms(e.updatedAt);
    }
    for (const e of entries(body.seen)) s.items[e.key] = Math.max(s.items[e.key] ?? 0, ms(e.updatedAt));
    if (Array.isArray(body.hiddenLinearTeams)) s.hiddenLinearTeams = strings(body.hiddenLinearTeams);
    if (Array.isArray(body.hiddenLinearProjects)) s.hiddenLinearProjects = strings(body.hiddenLinearProjects);
    const keys = Object.entries(s.items);
    if (keys.length > MAX_ITEMS) s.items = Object.fromEntries(keys.sort((a, b) => b[1] - a[1]).slice(0, MAX_ITEMS));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeAtomic(file, JSON.stringify(s));
    return s;
  };

  return { get, update };
}
