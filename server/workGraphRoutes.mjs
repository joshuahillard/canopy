// GET /api/workgraph/graph, /days?days=N, /snooze, /attention; POST /snooze. Reads the vault only; the one file written is the snooze list.
import fs from "node:fs";
import path from "node:path";
import { buildGraph, readReceiptDays } from "./workGraphData.mjs";
import { createWorkGraphActions, noteFile } from "./workGraphActions.mjs";
import { fail } from "./http.mjs";

const MAX_DAYS = 730;
const GRAPH_TTL_MS = 30_000;

export function createWorkGraph({ vaultPath, now = Date.now, snoozeFile } = {}) {
  const actions = createWorkGraphActions({ snoozeFile, now });
  let cached = null; // { vault, t, graph }: the attention badge polls, so it reuses the last build for a few seconds

  const vaultOf = () => {
    const vault = process.env.CANOPY_WORKGRAPH_VAULT || vaultPath?.() || null;
    return vault && fs.statSync(vault, { throwIfNoEntry: false })?.isDirectory() ? vault : null;
  };
  const build = (vault) => {
    const t = now();
    const graph = buildGraph({ vault, receiptsDir: path.join(vault, "Operations", "Work Memory", "receipts"), now: t });
    cached = { vault, t, graph };
    return graph;
  };

  async function handle(req, res, url, { json, readBody }) {
    const route = /^\/api\/workgraph\/(graph|days|snooze|attention)$/.exec(url.pathname)?.[1];
    if (!route) return false;
    let vault = null;
    try {
      if (req.method !== "GET" && !(route === "snooze" && req.method === "POST")) throw fail(405, route === "snooze" ? "GET or POST only" : "GET only");
      vault = vaultOf();
      if (!vault) return json(res, 200, { needsVault: true }), true;
      const dir = path.join(vault, "Operations", "Work Memory", "receipts");
      if (route === "graph") json(res, 200, { ...build(vault), snoozed: actions.snoozed() });
      else if (route === "days") {
        const n = Number.parseInt(url.searchParams.get("days") ?? "", 10);
        json(res, 200, { days: readReceiptDays(dir, { days: Number.isFinite(n) && n > 0 ? Math.min(n, MAX_DAYS) : 365, now: now() }) });
      } else if (route === "attention") {
        const t = now();
        const graph = cached && cached.vault === vault && t >= cached.t && t - cached.t < GRAPH_TTL_MS ? cached.graph : build(vault);
        json(res, 200, actions.attentionOf(graph));
      } else if (req.method === "GET") json(res, 200, { snoozed: actions.snoozed() });
      else {
        readBody(req, res, (b) => {
          try { json(res, 200, { snoozed: actions.setSnooze(vault, b) }); } catch (err) { json(res, err.status ?? 500, { error: err.status ? err.message : "Could not save the snooze" }); }
        });
      }
    } catch (err) {
      json(res, err.status ?? 500, { error: err.status ? err.message : `Could not read the work graph from "${path.basename(vault ?? "")}"` });
    }
    return true;
  }

  /** The absolute file of a note in the scan index, for reveal. Throws a 400 for anything else. */
  function noteFileOf(rel) {
    const vault = vaultOf();
    if (!vault) throw fail(400, "No vault is set.");
    return noteFile(vault, rel);
  }
  return { handle, noteFileOf };
}
