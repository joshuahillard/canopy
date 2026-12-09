import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { json } from "./http.mjs";
import { createWorkGraph } from "./workGraphRoutes.mjs";

const roots = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "wg-route-")); roots.push(d); return d; };
after(() => { for (const d of roots) fs.rmSync(d, { recursive: true, force: true }); });

const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime();

async function call(wg, method, target) {
  const res = { head: null, body: "", writeHead(c, h) { this.head = { c, h }; }, end(b) { this.body = b; } };
  const handled = await wg.handle({ method }, res, new URL(target, "http://x"), { json });
  return { handled, code: res.head?.c, body: res.body ? JSON.parse(res.body) : null };
}

function vaultWithData() {
  const vault = mk();
  fs.writeFileSync(path.join(vault, "A.md"), "---\nnode_kind: output\ntitle: A\n---\n[[B]]\n");
  fs.writeFileSync(path.join(vault, "B.md"), "---\nnode_kind: project\ntitle: B\n---\n");
  const dir = path.join(vault, "Operations/Work Memory/receipts/2026-06-15");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "r.json"), JSON.stringify({ recorded_at: new Date(2026, 5, 15, 9).toISOString(), capture_source: "stop-hook", session_id: "s", evidence: { files_touched: [path.join(vault, "A.md")], commit_refs_observed: ["abcdef1"] } }));
  return vault;
}

test("graph route returns the payload shape", async () => {
  const vault = vaultWithData();
  const wg = createWorkGraph({ vaultPath: () => vault, now: () => NOW });
  const r = await call(wg, "GET", "/api/workgraph/graph");
  assert.equal(r.handled, true);
  assert.equal(r.code, 200);
  assert.deepEqual(r.body.kinds, ["output", "project"]);
  assert.equal(r.body.nodes.length, 2);
  assert.equal(r.body.links.length, 1);
  assert.equal(r.body.heat.length, 365);
  assert.equal(r.body.days, 90);
  assert.equal(r.body.flow.asks, 1);
  assert.ok(typeof r.body.generated === "string");
});

test("non-GET is 405 and other paths are left alone", async () => {
  const wg = createWorkGraph({ vaultPath: () => vaultWithData(), now: () => NOW });
  assert.equal((await call(wg, "POST", "/api/workgraph/graph")).code, 405);
  assert.equal((await call(wg, "GET", "/api/workgraph/nope")).handled, false);
});

test("no vault or a missing folder answers needsVault", async () => {
  for (const p of [null, path.join(os.tmpdir(), "wg-route-missing-folder")]) {
    const r = await call(createWorkGraph({ vaultPath: () => p }), "GET", "/api/workgraph/graph");
    assert.equal(r.code, 200);
    assert.deepEqual(r.body, { needsVault: true });
  }
});

test("days route defaults to 365, honors N and caps at 730", async () => {
  const wg = createWorkGraph({ vaultPath: () => vaultWithData(), now: () => NOW });
  assert.equal((await call(wg, "GET", "/api/workgraph/days")).body.days.length, 365);
  const r = await call(wg, "GET", "/api/workgraph/days?days=7");
  assert.equal(r.body.days.length, 7);
  assert.deepEqual(r.body.days.at(-1), { date: "2026-06-15", total: 1, commits: 1, sessions: 1, byRepo: {}, bySource: { "stop-hook": 1 } });
  assert.equal((await call(wg, "GET", "/api/workgraph/days?days=9999")).body.days.length, 730);
});

test("the env override wins and a read error is a short 500 without paths", async () => {
  const vault = vaultWithData();
  process.env.CANOPY_WORKGRAPH_VAULT = vault;
  try {
    const r = await call(createWorkGraph({ vaultPath: () => null, now: () => NOW }), "GET", "/api/workgraph/graph");
    assert.equal(r.body.nodes.length, 2);
    const bad = await call(createWorkGraph({ vaultPath: () => null, now: () => { throw new Error(`boom ${vault}`); } }), "GET", "/api/workgraph/graph");
    assert.equal(bad.code, 500);
    assert.ok(!bad.body.error.includes(path.dirname(vault)));
    assert.ok(bad.body.error.includes(path.basename(vault)));
  } finally { delete process.env.CANOPY_WORKGRAPH_VAULT; }
});
