// Work graph actions: snooze list, attention list, and the note path guard for reveal. Never reads or returns note text.
import fs from "node:fs";
import path from "node:path";
import { dayOf, scanVault } from "./workGraphData.mjs";
import { readJson, writeAtomic } from "./jsonFile.mjs";
import { fail } from "./http.mjs";

const MAX_SNOOZE_DAYS = 90;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The absolute file of a note that is in the scan index, or a 400. Rejects `..` and anything that resolves outside the vault. */
export function noteFile(vault, rel) {
  if (typeof rel !== "string" || !rel || rel.split(/[\\/]/).includes("..") || !scanVault(vault).index.has(rel)) throw fail(400, "Not a note in the work graph.");
  const abs = path.resolve(vault, rel);
  let real = abs;
  try { real = fs.realpathSync(abs); } catch { return abs; }
  const root = fs.realpathSync(vault);
  if (real !== root && !real.startsWith(root + path.sep)) throw fail(400, "Not a note in the work graph.");
  return abs;
}

export function createWorkGraphActions({ snoozeFile, now = Date.now }) {
  /** { path: 'YYYY-MM-DD' } with expired entries dropped; the file is rewritten when any were. */
  function snoozed() {
    if (!snoozeFile) return {};
    const today = dayOf(now());
    const all = readJson(snoozeFile, {});
    const live = Object.fromEntries(Object.entries(all && typeof all === "object" ? all : {}).filter(([, d]) => DAY.test(d) && d >= today));
    if (Object.keys(live).length !== Object.keys(all ?? {}).length) writeAtomic(snoozeFile, JSON.stringify(live));
    return live;
  }

  function setSnooze(vault, body) {
    if (!snoozeFile) throw fail(503, "Snooze is not available.");
    const { path: rel, until } = body ?? {};
    noteFile(vault, rel);
    const live = snoozed();
    if (until === null) delete live[rel];
    else {
      const t = now();
      const limit = dayOf(t + MAX_SNOOZE_DAYS * 86_400_000);
      if (typeof until !== "string" || !DAY.test(until) || Number.isNaN(Date.parse(`${until}T12:00:00`))) throw fail(400, "until must be YYYY-MM-DD or null.");
      if (until < dayOf(t)) throw fail(400, "until is in the past.");
      if (until > limit) throw fail(400, `until is more than ${MAX_SNOOZE_DAYS} days out.`);
      live[rel] = until;
    }
    writeAtomic(snoozeFile, JSON.stringify(live));
    return live;
  }

  /** { count, items } of the nodes with an attention flag that are not snoozed, from an already built graph. */
  function attentionOf(graph) {
    const hidden = snoozed();
    const items = Object.entries(graph.attn)
      .map(([i, a]) => ({ path: graph.nodes[i][0], title: graph.nodes[i][2], kind: graph.kinds[graph.nodes[i][1]], reason: a.why, since: a.since }))
      .filter((x) => !hidden[x.path])
      .sort((a, b) => a.since.localeCompare(b.since) || a.path.localeCompare(b.path))
      .map(({ since, ...x }) => x);
    return { count: items.length, items };
  }

  return { snoozed, setSnooze, attentionOf };
}
