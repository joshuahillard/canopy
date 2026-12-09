// GET /api/workgraph/graph and /api/workgraph/days?days=N, read only.
import fs from "node:fs";
import path from "node:path";
import { buildGraph, readReceiptDays } from "./workGraphData.mjs";
import { fail } from "./http.mjs";

const MAX_DAYS = 730;

export function createWorkGraph({ vaultPath, now = Date.now } = {}) {
  async function handle(req, res, url, { json }) {
    const route = /^\/api\/workgraph\/(graph|days)$/.exec(url.pathname)?.[1];
    if (!route) return false;
    let vault = null;
    try {
      if (req.method !== "GET") throw fail(405, "GET only");
      vault = process.env.CANOPY_WORKGRAPH_VAULT || vaultPath?.() || null;
      if (!vault || !fs.statSync(vault, { throwIfNoEntry: false })?.isDirectory()) return json(res, 200, { needsVault: true }), true;
      const dir = path.join(vault, "Operations", "Work Memory", "receipts");
      if (route === "graph") json(res, 200, buildGraph({ vault, receiptsDir: dir, now: now() }));
      else {
        const n = Number.parseInt(url.searchParams.get("days") ?? "", 10);
        json(res, 200, { days: readReceiptDays(dir, { days: Number.isFinite(n) && n > 0 ? Math.min(n, MAX_DAYS) : 365, now: now() }) });
      }
    } catch (err) {
      json(res, err.status ?? 500, { error: err.status ? err.message : `Could not read the work graph from "${path.basename(vault ?? "")}"` });
    }
    return true;
  }
  return { handle };
}
