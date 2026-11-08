import crypto from "node:crypto";
import fs from "node:fs";
import { writeAtomic } from "./jsonFile.mjs";
import { runClaude } from "./titles.mjs";

const RETRY_MS = 10 * 60_000;
const BATCH = 12;

// One answer per chat and title. The ask changes with every message, so it is not part of the key.
const keyOf = (key, title) => `${key}|${crypto.createHash("sha1").update(title).digest("hex")}`;

export function createTopicClassifier({ file, run = (p) => runClaude(p, { model: "haiku" }), now = Date.now } = {}) {
  let cache = {};
  let busy = false;
  let ver = 0;
  const pending = new Map();
  try { cache = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  const save = () => { try { writeAtomic(file, JSON.stringify(cache)); } catch {} };

  let known = [];
  async function work() {
    busy = true;
    try {
      while (pending.size) {
        const batch = [...pending.entries()].slice(0, BATCH);
        for (const [k] of batch) pending.delete(k);
        const list = known;
        const prompt = `Known projects: ${list.join(", ")}.\nFor each chat below, reply with JSON only, an array of {"id": number, "project": one of the known projects or "Other", "feature": a 2 to 5 word feature name, "drop": true for test, ping or trivial chats}.\n\n` +
          batch.map(([, j], i) => `id ${i}: title: ${j.title}; ask: ${(j.ask || "").slice(0, 200)}`).join("\n");
        let rows = null;
        try { rows = JSON.parse(String(await run(prompt)).match(/\[[\s\S]*\]/)?.[0]); } catch {}
        if (!Array.isArray(rows)) rows = null;
        batch.forEach(([k, j], i) => {
          for (const old of Object.keys(cache)) if (old !== k && old.startsWith(`${j.key}|`)) delete cache[old];
          const r = rows?.find((x) => x && x.id === i);
          if (!r) { cache[k] = { retryAt: now() + RETRY_MS }; return; }
          cache[k] = {
            project: list.includes(r.project) ? r.project : "Other",
            feature: String(r.feature ?? "").slice(0, 60),
            drop: r.drop === true,
          };
        });
        save();
        ver++;
      }
    } finally { busy = false; }
  }

  return {
    get(key, title) {
      const c = cache[keyOf(key, title)];
      return c?.project ? { project: c.project, feature: c.feature, drop: c.drop } : null;
    },
    queue(items, knownNow) {
      for (const { key, title, ask } of items) {
        const k = keyOf(key, title);
        const c = cache[k];
        if (c?.project || (c?.retryAt && now() < c.retryAt)) continue;
        pending.set(k, { key, title, ask });
      }
      known = [...knownNow];
      if (pending.size && !busy) work();
    },
    version: () => ver,
    idle: () => !busy && !pending.size,
  };
}
